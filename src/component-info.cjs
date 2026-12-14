'use strict';

const command = [
  'printf "\\nSOC="; getprop ro.soc.manufacturer; getprop ro.soc.model; getprop ro.board.platform',
  'printf "\\nMODEM="; getprop gsm.version.baseband',
  'printf "\\nRF="; getprop ro.hardware.radio',
  'printf "\\nWIFIDRIVER="; sed -n "s/^DRIVER=//p" /sys/class/net/wlan0/device/uevent 2>/dev/null',
  'printf "\\nCYCLES="; cat /sys/class/power_supply/battery/cycle_count 2>/dev/null || dumpsys battery | sed -nE "s/^ *(Cycle count|cycle count): *([0-9]+) *$/\\2/p"',
  'printf "\\nFULL="; cat /sys/class/power_supply/battery/charge_full 2>/dev/null',
  'printf "\\nDESIGN="; cat /sys/class/power_supply/battery/charge_full_design 2>/dev/null',
  'printf "\\nCAMERAS="; dumpsys media.camera 2>/dev/null | awk \'/static information:/{use=1; print; next} /dumpState:/{use=0} use && /android.lens.facing |android.sensor.info.pixelArraySize |android.info.supportedHardwareLevel |android.lens.info.availableFocalLengths |android.sensor.info.physicalSize |android.lens.info.availableApertures /{print;getline;print}\'',
  'printf "\\nMICS="; dumpsys media.audio_policy 2>/dev/null | grep -oE "AUDIO_DEVICE_IN_(BUILTIN_MIC|BACK_MIC|WIRED_HEADSET|USB_HEADSET|BLUETOOTH_SCO_HEADSET)" | sort -u',
  'printf "\\nSENSORLIST="; dumpsys sensorservice 2>/dev/null | grep -E "0x[0-9a-fA-F]+\\).*type: android.sensor" | head -64',
].join('; ');

function componentInfo(part) {
  const rows=[];
  function add(title,value) { if (value) rows.push({title,text:String(value)}); }
  const uniq = s=>[...new Set(s.split(/[,\n]/).map(x=>x.trim()).filter(Boolean))].join(' · ');
  add('SoC / board platform',uniq(part('SOC')));
  add('Modem firmware',uniq(part('MODEM')));
  add('Radio hardware identifier',part('RF').trim() || 'Not reported');
  add('Wi-Fi driver',part('WIFIDRIVER').trim());
  const num = key=>/^\d+$/.test(part(key).trim()) ? Number(part(key).trim()) : null;
  const cycles=num('CYCLES'), full=num('FULL'), design=num('DESIGN');
  add('Battery cycle count',cycles===null?'Not reported':String(cycles));
  add('Learned full capacity',full>0 ? (full/1000).toFixed(0)+' mAh' : 'Not reported');
  add('Design capacity',design>0 ? (design/1000).toFixed(0)+' mAh' : 'Not reported');
  if (full>0 && design>0) add('Full capacity / design',(100*full/design).toFixed(1)+'%');
  const seen=new Set();
  for (const block of part('CAMERAS').split(/^== Camera HAL device /m).slice(1)) {
    const id=/\/([^/\s]+)\s+\(v[^)]*\) static information/.exec(block)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const field=name=>block.split('android.'+name+' (')[1]?.match(/^[^\n]*\n\s*\[([^\]]+)\]/)?.[1].trim();
    const size=field('sensor.info.pixelArraySize')?.split(/\s+/), face=field('lens.facing'), focal=field('lens.info.availableFocalLengths'), level=field('info.supportedHardwareLevel');
    const physical=field('sensor.info.physicalSize')?.split(/\s+/), apertures=field('lens.info.availableApertures')?.split(/\s+/);
    const info=[face,physical?.length===2 ? physical.map(Number).join(' × ')+' mm sensor':'',apertures?.map(a=>'ƒ/'+Number(a)).join(', '),size?.length===2?size.join(' × ')+' pixels':'',focal?focal+' mm':'',level?'Camera2 '+(['Limited','Full','Legacy','Level 3','External'][level] || level):''].filter(Boolean);
    add('Camera '+id,info.join(' · '));
  }
  add('Audio input routes',uniq(part('MICS').replaceAll('AUDIO_DEVICE_IN_','').replaceAll('_',' ').toLowerCase()));
  const sensors=part('SENSORLIST').split('\n').flatMap(l=>{
    const m=/0x[\da-f]+\)\s*([^|]+)\|\s*([^|]+)\|/i.exec(l);
    return m?[m[1].trim()+' ('+m[2].trim()+')']:[];
  });
  if(sensors.length) add('Android sensor inventory',[...new Set(sensors)].join(' · '));
  return rows;
}
module.exports={command,componentInfo};
