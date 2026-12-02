'use strict';

// Classify the active user's settings on Android. Other accessibility service
// identities, window data and audio endpoints never leave the phone.
const configProbe = String.raw`
pkg=com.google.android.marvin.talkback
short="$pkg/.TalkBackService"
full="$pkg/$pkg.TalkBackService"
list=$(cmd package query-services --brief --user current -a android.accessibilityservice.AccessibilityService -p "$pkg" 2>/dev/null) && {
  if printf '%s\n' "$list" | grep -Eq '^[[:space:]]*com\.google\.android\.marvin\.talkback/(com\.google\.android\.marvin\.talkback)?\.TalkBackService[[:space:]]*$'; then
    echo available=yes
  elif printf '%s\n' "$list" | grep -Eiq '^(no services found|[0-9]+ services? found:?)$'; then
    echo available=no
  fi
}
flag() {
  value=$(settings --user current get secure "$2" 2>/dev/null) || return
  case "$value" in 0|1|null) printf '%s=%s\n' "$1" "$value";; esac
}
targets() {
  value=$(settings --user current get secure "$2" 2>/dev/null) || return
  case "$value" in
    "$short"|"$full") state=only;;
    *[!a-zA-Z0-9_:./\$-]*) return;;
    *) case ":$value:" in *:"$short":*|*:"$full":*) state=multiple;; *) state=absent;; esac;;
  esac
  printf '%s=%s\n' "$1" "$state"
}
flag master accessibility_enabled
flag shortcutSwitch accessibility_shortcut_enabled
flag confirmed accessibility_shortcut_dialog_shown
targets services enabled_accessibility_services
targets hardware accessibility_shortcut_target_service
`;

// Some accessibility dumps identify bound services by localized labels only.
// Ask ActivityManager about this exact component. Require a completed binding
// and a system-server client on the same intent for the active Android user.
const boundProbe = String.raw`am get-current-user 2>/dev/null | sed -nE 's/^([0-9]+)$/current=\1/p'
dumpsys activity -a services com.google.android.marvin.talkback/.TalkBackService 2>/dev/null | sed -nE '
s/^[[:space:]]*\(nothing\)[[:space:]]*$/empty=yes/p
/^[[:space:]]*\* ServiceRecord\{/ {
  s/^.*ServiceRecord\{[[:xdigit:]]+ u([0-9]+) com\.google\.android\.marvin\.talkback\/(com\.google\.android\.marvin\.talkback)?\.TalkBackService[}[:space:]].*/service=\1/p
}
s/^[[:space:]]*\* IntentBindRecord\{.*/binding=new/p
s/^[[:space:]]*requested=true received=true hasBound=true( .*)?$/binding=connected/p
s/^[[:space:]]*\* Client AppBindRecord\{[[:xdigit:]]+ ProcessRecord\{[[:xdigit:]]+ [0-9]+:system\/1000\}\}.*/client=system/p
' 2>/dev/null`;

// Android can alias STREAM_ACCESSIBILITY to STREAM_MUSIC. Read the
// accessibility block itself, stopping at the next stream or blank line.
const audioProbe = String.raw`dumpsys audio 2>/dev/null | sed -nE '
/^[[:space:]]*-[[:space:]]+STREAM_ACCESSIBILITY([[:space:]]+\([^)]*\))?:[[:space:]]*$/,/^[[:space:]]*(-|$)/ {
  s/^[[:space:]]*Max:[[:space:]]*([0-9]+)[[:space:]]*$/max=\1/p
  s/^[[:space:]]*streamVolume:[[:space:]]*([0-9]+)[[:space:]]*$/volume=\1/p
  s/^[[:space:]]*Current:.*\(speaker\):[[:space:]]*([0-9]+)(,.*)?[[:space:]]*$/speakerVolume=\1/p
  s/^[[:space:]]*Muted:[[:space:]]*(true|false)[[:space:]]*$/mute=\1/p
  s/^[[:space:]]*Muted Internally:[[:space:]]*(true|false)[[:space:]]*$/internalMute=\1/p
  s/^[[:space:]]*Devices:[[:space:]]*speaker(\([[:xdigit:]]+\))?[[:space:]]*$/route=speaker/p
  s/^[[:space:]]*Devices:[[:space:]]*(headset|headphone|earpiece|line|bt_[a-z0-9_]+|ble_[a-z0-9_]+|usb[a-z0-9_]*|hdmi[a-z0-9_]*|remote_submix)(\([[:xdigit:]]+\))?[[:space:]]*$/route=other/p
}' 2>/dev/null`;

function fields(text) {
  return Object.fromEntries(text.trim().split(/\r?\n/).map(line => line.split('=', 2)));
}

function speakerStatus(text) {
  const { route, volume, max, speakerVolume, mute, internalMute } = fields(text);
  const numeric = value => /^\d+$/.test(value) ? Number(value) : null;
  const muted = mute === 'true' || internalMute === 'true' ? true : mute === 'false' ? false : null;
  return {
    route: ['speaker', 'other'].includes(route) ? route : 'unknown',
    volume: numeric(volume ?? (route === 'speaker' ? speakerVolume : undefined)),
    max: numeric(max), muted,
  };
}

function bindingStatus(text) {
  let current, user, connected = false;
  for (const line of text.split(/\r?\n/)) {
    const [field, value] = line.split('=');
    if (field === 'current') current = value;
    else if (field === 'empty') return false;
    else if (field === 'service') {
      user = value;
      connected = false;
    } else if (field === 'binding') connected = value === 'connected';
    else if (field === 'client' && value === 'system' && current && user === current && connected) return true;
  }
  return null;
}

async function readTalkBack(shell) {
  const read = async command => {
    try { return await shell([command]); } catch { return ''; }
  };
  const [config, audio] = await Promise.all([read(configProbe), read(audioProbe)]);
  const { available: installed, master, services, shortcutSwitch, hardware, confirmed } = fields(config);
  const available = installed === 'yes' ? true : installed === 'no' ? false : null;
  let enabled = null;
  if (available === false || master === '0' || services === 'absent') enabled = false;
  else if (master === '1' && ['only', 'multiple'].includes(services)) enabled = true;
  return {
    available, enabled,
    bound: enabled === false ? false : bindingStatus(await read(boundProbe)),
    shortcutReady: available === true && hardware === 'only' && ['1', 'null'].includes(shortcutSwitch),
    shortcutConfirmed: confirmed === '1' ? true : ['0', 'null'].includes(confirmed) ? false : null,
    speaker: speakerStatus(audio),
  };
}

module.exports = { readTalkBack };
