// SPDX-License-Identifier: Apache-2.0
#include "common.h"
#include "omnicast_usb_panel.h"
#ifdef HAVE_USB
#include <libusb-1.0/libusb.h>
#include <stdio.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void
read_name(libusb_device_handle *handle, uint8_t index, char *out, size_t cap) {
    int len = handle && index ? libusb_get_string_descriptor_ascii(handle, index,
                      (unsigned char *) out, (int) cap - 1) : 0;
    out[len > 0 ? len : 0] = 0;
    for (char *c = out; *c; ++c) if ((unsigned char) *c < 32) *c = ' ';
}

static const char *
phone_kind(libusb_device *dev, const struct libusb_device_descriptor *desc) {
    bool adb = false, media = false, mobile = false;
    struct libusb_config_descriptor *config;
    if (!libusb_get_config_descriptor(dev, 0, &config)) {
        for (unsigned i = 0; i < config->bNumInterfaces; ++i) {
            const struct libusb_interface *iface = &config->interface[i];
            for (int j = 0; j < iface->num_altsetting; ++j) {
                const struct libusb_interface_descriptor *alt = &iface->altsetting[j];
                adb |= alt->bInterfaceClass == 255 && alt->bInterfaceSubClass == 66 && alt->bInterfaceProtocol == 1;
                media |= alt->bInterfaceClass == 6;
                mobile |= alt->bInterfaceClass == 255 && alt->bInterfaceSubClass == 254 && alt->bInterfaceProtocol == 2;
            }
        }
        libusb_free_config_descriptor(config);
    }
    if (desc->idVendor == 0x05ac) return mobile || (desc->idProduct >= 0x12a0 && desc->idProduct <= 0x12ff) ? "apple" : NULL;
    if (adb || (desc->idVendor == 0x18d1 && desc->idProduct >= 0x2d00 && desc->idProduct <= 0x2d05)) return "android";
    // MTP/PTP by itself also describes cameras. Match phone vendors for this fallback.
    switch (desc->idVendor) {
        case 0x04e8: case 0x18d1: case 0x22b8: case 0x2717: case 0x12d1:
        case 0x2a70: case 0x22d9: case 0x0bb4: case 0x0fce: case 0x1004:
        case 0x339b: case 0x2d95: case 0x04dd: case 0x2a45: case 0x17ef: return media ? "android" : NULL;
        default: return NULL;
    }
}

static int
out(libusb_device_handle *handle, uint8_t request, uint16_t id,
    uint16_t index, unsigned char *data, uint16_t len) {
    int result = libusb_control_transfer(handle, 0x40, request, id, index, data, len, 1200);
    if (result < 0) fprintf(stderr, "USB HID request %u: %s\n", request,libusb_error_name(result));
    return result;
}

// The same validated report and descriptor bytes feed UHID and AOA.
// Each local stdin frame has a two-byte big-endian length. EOF releases all IDs.
static int
run_panel(libusb_device_handle *handle) {
    unsigned char version[2], header[2], buf[512];
    if (libusb_control_transfer(handle, 0xc0, 51, 0, 0, version, 2, 1200) != 2
            || (version[0] + 256 * version[1]) < 2) return 2;
    bool registered[2] = {false,false};
    int status = 0;
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
#endif
    while (fread(header, 1, 2, stdin) == 2) {
        unsigned len = header[0] * 256u + header[1];
        if (len < 3 || len > sizeof(buf) || fread(buf, 1, len, stdin) != len) { status = 3; break; }
        unsigned id = buf[1] * 256u + buf[2];
        if (id < 0x4100 || id > 0x4101) { status = 3; break; }
        unsigned slot = id - 0x4100;
        if (buf[0] == 12 && len >= 10 && !registered[slot]) {
            unsigned off = 8u + buf[7];
            if (off + 2 > len) { status = 3; break; }
            unsigned size = buf[off] * 256u + buf[off + 1];
            if (!size || size != len - off - 2 || out(handle,54,slot+1,size,NULL,0) != 0) { status = 4; break; }
            registered[slot] = true;
            if (out(handle,56,slot+1,0,buf+off+2,size) != (int)size) { status = 4; break; }
            if (registered[0] && registered[1]) { puts("READY"); fflush(stdout); }
        } else if (buf[0] == 13 && registered[slot] && len == (slot ? 9u : 13u)
                && buf[3] == 0 && buf[4] == len - 5) {
            if (out(handle,57,slot+1,0,buf+5,len-5) != (int)(len-5)) { status = 4; break; }
        } else if (buf[0] == 14 && registered[slot]) {
            if (out(handle,55,slot+1,0,NULL,0) != 0) { status = 4; break; }
            registered[slot] = false;
        } else { status = 3; break; }
    }
    for (unsigned i = 0; i < 2; ++i) if (registered[i]) out(handle,55,1+i,0,NULL,0);
    return status;
}

int
sc_omnicast_usb_panel(const char *selected) {
    libusb_context *ctx;
    if (libusb_init(&ctx)) return 1;
    libusb_device **list;
    ssize_t count = libusb_get_device_list(ctx, &list);
    int ret = selected || count < 0 ? 1 : 0;
    for (ssize_t i = 0; i < count; ++i) {
        libusb_device *dev = list[i];
        struct libusb_device_descriptor d;
        if (libusb_get_device_descriptor(dev,&d)) continue;
        const char *kind = phone_kind(dev,&d);
        if (!kind) continue;
        char token[48];
        snprintf(token,sizeof(token),"%u-%u-%04x-%04x",libusb_get_bus_number(dev),libusb_get_device_address(dev),d.idVendor,d.idProduct);
        if (selected && strcmp(token,selected)) continue;
        libusb_device_handle *handle = NULL;
        libusb_open(dev,&handle);
        if (selected) {
            if (handle && !strcmp(kind,"android")) ret = run_panel(handle);
        } else {
            char name[128], serial[128];
            read_name(handle,d.iProduct,name,sizeof(name));
            read_name(handle,d.iSerialNumber,serial,sizeof(serial));
            printf("%s\t%s\t%s\t%s\n",token,kind,name,serial);
        }
        if (handle) libusb_close(handle);
        if (selected) break;
    }
    if (count >= 0) libusb_free_device_list(list,1);
    libusb_exit(ctx);
    return ret;
}
#endif
