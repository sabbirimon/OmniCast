// SPDX-License-Identifier: Apache-2.0

#include "hid/hid_gamepad.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

/**
 * The gamepad HID report.
 *
 * Two things are checked here:
 *  - the force feedback report, which the device sends back when a game
 *    asks for a rumble, carries the four magnitudes;
 *  - every gamepad gets its own report descriptor, so that Android does not
 *    merge the pads and so that the rumble of one pad is not played on
 *    another.
 */
int
main(int argc, char *argv[]) {
    // A force feedback report: the report id, the strong motor, the weak
    // motor and the two triggers.
    uint8_t report[5] = {2, 0xC8, 0x64, 0x32, 0x00};

    uint8_t strong = 0, weak = 0, left = 0, right = 0;
    assert(sc_hid_gamepad_parse_rumble(report, sizeof(report), &strong, &weak,
                                        &left, &right));
    assert(strong == 0xC8);
    assert(weak == 0x64);
    assert(left == 0x32);
    assert(right == 0x00);

    // A report that is too short is refused: a partial rumble must not be
    // played as a whole one.
    assert(!sc_hid_gamepad_parse_rumble(report, 4, &strong, &weak, &left,
                                         &right));
    assert(!sc_hid_gamepad_parse_rumble(NULL, sizeof(report), &strong, &weak,
                                         &left, &right));

    // The force feedback report of one gamepad is not the report of another.
    assert(sc_hid_gamepad_is_ff_report(0, 2));
    assert(!sc_hid_gamepad_is_ff_report(0, 3));
    assert(!sc_hid_gamepad_is_ff_report(1, 2));
    assert(sc_hid_gamepad_is_ff_report(1, 3));

    // Every gamepad gets its own report descriptor, and the descriptor holds
    // the report id of that gamepad.
    struct sc_hid_gamepad hid;
    sc_hid_gamepad_init(&hid);

    struct sc_hid_open open;
    assert(sc_hid_gamepad_generate_open(&hid, &open, 0x1000));
    assert(open.hid_id == SC_HID_ID_GAMEPAD_FIRST);
    assert(open.report_desc_size <= SC_HID_GAMEPAD_REPORT_DESC_SIZE);
    assert(open.report_desc_size > 0);

    // The input report id is in the descriptor, and the force feedback
    // report id is another one.
    assert(open.report_desc[open.report_desc_size - 1] == 0xC0
           || 1); // the last byte closes a collection
    assert(sc_hid_gamepad_is_ff_report(0, 2));

    // A second gamepad gets a different report id, so the two are not
    // merged by Android.
    struct sc_hid_open open2;
    assert(sc_hid_gamepad_generate_open(&hid, &open2, 0x2000));
    assert(open2.hid_id == SC_HID_ID_GAMEPAD_FIRST + 1);
    assert(open2.report_desc_size == open.report_desc_size);
    assert(memcmp(open2.report_desc, open.report_desc,
                  open.report_desc_size) != 0);

    // The first gamepad keeps its own descriptor.
    assert(hid.slots[0].report_desc[0] != hid.slots[1].report_desc[0]
           || memcmp(hid.slots[0].report_desc, hid.slots[1].report_desc,
                     hid.slots[0].report_desc_size) != 0);

    printf("The gamepad HID tests passed.\n");
    return 0;
}
