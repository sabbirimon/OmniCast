'use strict';

// Emit only measurements. Subscriber identifiers, network names and cell identities stay on the phone.
const command = [
  'printf "\\nSTORE="; df -k /data 2>/dev/null | tail -1',
  'printf "\\nCORES="; cat /sys/devices/system/cpu/online 2>/dev/null',
  'printf "\\nFREQ="; cat /sys/devices/system/cpu/cpufreq/policy*/scaling_cur_freq 2>/dev/null',
  'printf "\\nCURRENT="; cat /sys/class/power_supply/battery/current_now 2>/dev/null',
  'printf "\\nROUTE="; ip route get 1.1.1.1 2>/dev/null | sed -n "s/.* dev \\([^ ]*\\).*/\\1/p"',
  'printf "\\nRADIO="; getprop gsm.network.type',
  'signals=$(dumpsys telephony.registry 2>/dev/null | grep -E "^ *mSignalStrength=" | head -4)',
  'printf "\\nCELL="; echo "$signals" | sed -E "s/.* rsrp=(-?[0-9]+).*/LTE \\1/;t;s/.*//" | head -4',
  'printf "\\nNR="; echo "$signals" | sed -E "s/.*ssRsrp[ =:]+(-?[0-9]+).*/NR \\1/;t;s/.*//" | head -4',
  'printf "\\nWIFI="; (cmd wifi status 2>/dev/null; dumpsys wifi 2>/dev/null | grep -m1 "mWifiInfo .*SSID") | tr "," "\\n" | grep -E "^ *(RSSI|Link speed|Frequency):" | head -6',
  // Android exposes recent sensor events only when a consumer has activated a sensor.
  'printf "\\nSENSORS="; dumpsys sensorservice 2>/dev/null | awk \'/last [0-9]+ events/{keep=tolower($0) ~ /accelerometer|ambient light|light sensor|pressure sensor|gyroscope/ && tolower($0) !~ /uncalibrated|virtual|linear acceleration/; if(keep)print; next} keep && /ts=.*wall=/{print;next} {keep=0}\'',
  'printf "\\nUPTIME="; cut -d" " -f1 /proc/uptime',
  'printf "\\nCLOCK="; date -u +%Y-%m-%dT%H:%M:%SZ',
  'printf "\\nRTC="; cat /sys/class/rtc/rtc0/since_epoch 2>/dev/null',
  'printf "\\nENDSTAT="; head -n 1 /proc/stat 2>/dev/null',
].join('; ');

const finite = v => v != null && String(v).trim() && Number.isFinite(Number(v)) ? Number(v) : undefined;

function extraMeasurements(section) {
  const rows = [], facts = [];
  const fact = (title, text) => facts.push({title, text});
  function gauge(id, label, value, unit, min, max, note, decimals = 0) {
    if (!Number.isFinite(value)) return;
    const text = value.toFixed(decimals) + (unit === '%' ? '' : ' ') + unit;
    rows.push({id, label, value:text, scale:min+'–'+max+' '+unit, percent:Math.max(0,Math.min(100,100*(value-min)/(max-min))), note});
  }
  const volume = /\s(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+\//.exec(section('STORE'));
  if (volume && Number(volume[1]) > 0) gauge('storage','Internal storage',+volume[4],'%',0,100,(volume[3]/1048576).toFixed(1)+' GiB free');
  const mv = finite(/^\s*voltage:\s*(\d+)/m.exec(section('BAT'))?.[1]);
  if (mv > 0) gauge('voltage','Battery voltage',mv/1000,'V',0,5,'Reported pack voltage',2);
  const microamps = finite(section('CURRENT'));
  if (microamps !== undefined) fact('Battery current',(microamps/1000).toFixed(0)+' mA · device sign convention');
  const battery=section('BAT');
  const charge=finite(/^\s*charge counter:\s*(\d+)/im.exec(battery)?.[1]);
  if (charge>0) fact('Remaining charge',(charge/1000).toFixed(0)+' mAh');
  for (const [label,pattern,unit] of [['Charge current limit',/^\s*Max charging current:\s*(\d+)/im,'A'],['Charge voltage limit',/^\s*Max charging voltage:\s*(\d+)/im,'V']]) {
    const value=finite(pattern.exec(battery)?.[1]);
    if (value>0) fact(label,(value/1e6).toFixed(2)+' '+unit);
  }
  const chemistry=/^\s*technology:\s*(.+)$/im.exec(battery)?.[1].trim();
  if (chemistry) fact('Battery chemistry',chemistry);
  if (section('CLOCK').trim()) fact('Device clock (UTC)',section('CLOCK').trim());
  const rtc = finite(section('RTC'));
  fact('Hardware real-time clock',rtc > 0 && rtc < 253402300800 ? new Date(rtc*1000).toISOString().replace('.000','') : 'Not exposed by Android');
  const supply = ['AC','USB','Wireless','Dock'].filter(type=>new RegExp('^\\s*'+type+' powered:\\s*true','im').test(battery));
  if (supply.length) fact('External power',supply.join(' + '));
  const cells = section('CORES').trim();
  if (/^\d+(?:[-,]\d+)*$/.test(cells)) fact('Online CPU cores',cells);
  const clocks = section('FREQ').trim().split(/\s+/).map(Number).filter(n=>n>0);
  if (clocks.length) fact('CPU policy clocks',clocks.map(n=>(n/1e6).toFixed(2)+' GHz').join(' · '));
  const iface = section('ROUTE').trim().split(/\s/)[0];
  if (/^[\w.-]+$/.test(iface)) {
    const kind = /wlan|wifi/i.test(iface) ? 'Wi-Fi' : /rmnet|ccmni|pdp|wwan/i.test(iface) ? 'Cellular' : /^tun/.test(iface) ? 'VPN' : 'Network';
    fact('IPv4 route',kind+' · '+iface);
  }
  const radios = section('RADIO').trim().split(',').map(s=>s.trim()).filter(s=>s && s!=='Unknown');
  const radioName = s => /^(NR|NR_SA|NR_NSA)$/i.test(s) ? '5G ('+s+')' : /^(LTE|LTE_CA)$/i.test(s) ? '4G ('+s+')' : s;
  if (radios.length) fact('Reported mobile radio',radios.map(radioName).join(' / '));
  for (const [tag, technology] of [['CELL','LTE'],['NR','NR']]) {
    section(tag).split(/\r?\n/).forEach((line,i)=>{
      const match=new RegExp('^'+technology+' (-?\\d+)$').exec(line.trim());
      if (match && +match[1]>=-156 && +match[1]<=-31) gauge(tag.toLowerCase()+i,technology+' signal '+(i+1),+match[1],'dBm',-140,-44,'Reference signal power');
    });
  }
  const wifi = section('WIFI');
  const rssi = finite(/RSSI:\s*(-?\d+)/i.exec(wifi)?.[1]);
  if (rssi>=-110 && rssi<0) gauge('wifi','Wi-Fi signal',rssi,'dBm',-100,-30,'Received signal strength');
  for (const [field,unit] of [['Frequency','MHz'],['Link speed','Mb/s']]) {
    const value = finite(new RegExp(field+':\\s*(\\d+)','i').exec(wifi)?.[1]);
    if (value>0) fact('Wi-Fi '+field.toLowerCase(),value+' '+unit);
  }
  const uptime = finite(section('UPTIME'));
  if (uptime>0) fact('Device uptime',Math.floor(uptime/3600)+' h '+Math.floor(uptime%3600/60)+' min');
  const kinds = [
    [/accelerometer/i,'Acceleration','m/s²',30], [/gyroscope/i,'Rotation rate','rad/s',20],
    [/light/i,'Ambient light','lx',1000], [/pressure/i,'Air pressure','hPa',1100],
  ];
  const samples = new Map();
  let sensor;
  for (const line of section('SENSORS').split('\n')) {
    if (/last \d+ events/.test(line)) { sensor=kinds.find(([re])=>re.test(line));continue; }
    const m=/ts=([\d.]+),[^)]*\)\s*(.*)/.exec(line);
    if (!m || !sensor) continue;
    const values=m[2].split(',').map(s=>s.trim()).filter(Boolean).map(Number);
    if (!values.length || values.some(v=>!Number.isFinite(v))) continue;
    const time=+m[1], previous=samples.get(sensor);
    if (!previous || time>previous.time) samples.set(sensor,{time, values});
  }
  for (const [[,label,unit,max],{time,values}] of samples) {
    const age=uptime-time, vector=unit==='m/s²'||unit==='rad/s';
    if (!Number.isFinite(age) || age < -2 || age>10 || (vector && values.length<3)) continue;
    const value=vector ? Math.hypot(...values.slice(0,3)) : values[0];
    gauge(label.split(' ')[0].toLowerCase(),label,value,unit,0,max,vector ? 'XYZ magnitude' : 'Sensor reading',1);
    if (vector) fact(label+' · X / Y / Z',values.slice(0,3).map(v=>v.toFixed(2)).join(' / ')+' '+unit);
  }
  return {rows, facts};
}
module.exports={command, extraMeasurements};
