'use strict';

// The Honor models of the Chinese market.
//
// The Google Play catalogue does not carry them: Play only lists the phones
// that ship with its services, and the phones of the Chinese market do not.
// So a phone that is sold only in China — and every Honor of the last few
// years is sold only in China first — answers with a code like "AAP-AN00"
// and nothing else.
//
// The codes are in the one place they can be read: the phone says its own
// name in "ro.config.marketing_name", but that name is in Chinese
// ("荣耀WIN"), and the app shows a name in the language of the person using
// it.
//
// So the names of the models are written down here, and the code of a phone
// is turned into the name it is sold under.
//
// The list is taken from Honor's own developer guide, which keeps the model
// table of every phone the company makes:
// https://developer.honor.com/cn/docs/game_center/guides/jieruzhinan/jixing
//
// Each entry is the code of the model and the name it is sold under. The
// names of the tablets carry "(tablet)", because a tablet is not a phone and
// is not shown as one.
//
// A model that is not here keeps the name the phone gives for itself, which
// is better than a wrong name.

const honorModels = {
  // The WIN series.
  'AAP-AN00': 'HONOR WIN',
  'AAK-AN00': 'HONOR WIN RT',
  'SER-AN00': 'HONOR WIN Turbo',
  'BRM-AN00': 'HONOR WIN2',
  'PPG-AN00': 'HONOR GT Pro',
  'AMG-AN00': 'HONOR GT',
  'DVD-AN00': 'HONOR Power',
  'DVD-AN80': 'HONOR Power (satellite)',
  'VCA-AN00': 'HONOR V Purse',

  // The Magic series.
  'ELZ-AN00': 'HONOR Magic3',
  'ELZ-AN10': 'HONOR Magic3 Pro',
  'ELZ-AN20': 'HONOR Magic3 Ultimate',
  'LGE-AN00': 'HONOR Magic4',
  'LGE-AN10': 'HONOR Magic4 Pro',
  'LGE-AN20': 'HONOR Magic4 Ultimate',
  'PGT-AN00': 'HONOR Magic5',
  'PGT-AN10': 'HONOR Magic5 Pro',
  'PGT-AN20': 'HONOR Magic5 Ultimate',
  'BVL-AN00': 'HONOR Magic6',
  'BVL-AN16': 'HONOR Magic6 Pro',
  'BVL-AN20': 'HONOR Magic6 Ultimate',
  'PTP-AN00': 'HONOR Magic7',
  'PTP-AN10': 'HONOR Magic7 Pro',
  'PTP-AN20': 'HONOR Magic7 RSR',
  'BKQ-AN00': 'HONOR Magic8',
  'BKQ-AN10': 'HONOR Magic8 Pro',
  'BKQ-AN20': 'HONOR Magic8 RSR',
  'LDY-AN00': 'HONOR Magic8 Pro Air',
  'VER-AN00': 'HONOR Magic Vs2',
  'VER-AN10': 'HONOR Magic V2',
  'FCP-AN10': 'HONOR Magic V3',
  'FLC-AN00': 'HONOR Magic Vs3',
  'MBH-AN10': 'HONOR Magic V5',
  'CLE-AN00': 'HONOR Magic V Flip2',
  'PNM-AN10': 'HONOR Magic V6',
  'MGI-AN00': 'HONOR Magic V',
  'FRI-AN00': 'HONOR Magic Vs',
  'LRA-AN00': 'HONOR Magic V Flip',

  // The number series.
  'NTH-AN00': 'HONOR 50',
  'RNA-AN00': 'HONOR 50 Pro',
  'JLH-AN00': 'HONOR 50 SE',
  'LSA-AN00': 'HONOR 60',
  'TNA-AN00': 'HONOR 60 Pro',
  'GIA-AN00': 'HONOR 60 SE',
  'FNE-AN00': 'HONOR 70',
  'SDY-AN00': 'HONOR 70 Pro',
  'ANN-AN00': 'HONOR 80',
  'ANP-AN00': 'HONOR 80 Pro',
  'ANB-AN00': 'HONOR 80 Pro (flat)',
  'GIA-AN80': 'HONOR 80 SE',
  'AGT-AN00': 'HONOR 80 GT',
  'REA-AN00': 'HONOR 90',
  'REP-AN00': 'HONOR 90 Pro',
  'MAG-AN00': 'HONOR 90 GT',
  'AMM-AN00': 'HONOR 300',
  'AMP-AN00': 'HONOR 300 Pro',
  'AMP-AN10': 'HONOR 300 Ultra',
  'DNN-AN00': 'HONOR 400',
  'DNP-AN00': 'HONOR 400 Pro',
  'MEY-AN00': 'HONOR 500',
  'MEP-AN00': 'HONOR 500 Pro',
  'VKJ-AN00': 'HONOR 600',
  'VKJ-AN90': 'HONOR 600',
  'VKI-AN00': 'HONOR 600 Pro',
  'MAA-AN00': 'HONOR 100',
  'MAA-AN10': 'HONOR 100 Pro',
  'ELI-AN00': 'HONOR 200',
  'ELP-AN00': 'HONOR 200 Pro',
  'ELI-NX9': 'HONOR 200',
  'ELP-NX9': 'HONOR 200 Pro',
  'ALT-AN00': 'HONOR Play9T',
  'ALT-NX1': 'HONOR 200 Smart',
  'ALT-NX3': 'HONOR 200 Smart',
  'LNA-AN00': 'HONOR X80i',
  'NIC-AN00': 'HONOR Play10C',
  'LOG-AN10': 'HONOR Play10',
  'NLA-AN00': 'HONOR Play10A',
  'VNE-AN40': 'HONOR Play7T',
  'RKY-AN10': 'HONOR Play7T',
  'CLK-AN00': 'HONOR Play8T',
  'JDY-AN00': 'HONOR Play9C',
  'CMA-AN40': 'HONOR Play6T',
  'TFY-AN40': 'HONOR Play6T Pro',

  // The X series.
  'TEL-AN00': 'HONOR X10',
  'KKG-AN00': 'HONOR X10 Max',
  'NTN-AN20': 'HONOR X20',
  'CHL-AN00': 'HONOR X20 SE',
  'ANY-AN00': 'HONOR X30',
  'TFY-AN00': 'HONOR X30i',
  'KKG-AN70': 'HONOR X30 Max',
  'RMO-AN00': 'HONOR X40',
  'DIO-AN00': 'HONOR X40i',
  'ADT-AN00': 'HONOR X40 GT',
  'ALI-AN00': 'HONOR X50',
  'ALP-AN00': 'HONOR X50 Pro',
  'CRT-AN00': 'HONOR X50i',
  // The same code is sold under two names: the "Play8T Pro" and the
  // "X50i+" are the same phone in two markets.
  'LLY-AN00': ['HONOR Play8T Pro', 'HONOR X50i+'],
  'BRC-AN00': 'HONOR X60',
  'BRP-AN00': 'HONOR X60 Pro',
  'BRP-AN80': 'HONOR X60 Pro (satellite)',
  'LYN-AN00': 'HONOR X60i',
  'AGI-AN00': 'HONOR X60 GT',
  'MTN-AN00': 'HONOR X70',
  'MTN-NX1': 'HONOR X70',
  'ABR-AN00': 'HONOR X70i',
  'MAA-NX1': 'HONOR 100',

  // The tablets.
  'S8-701w': 'HONOR Pad (tablet)',
  'JDN-W09': 'HONOR Pad 2 (tablet)',
  'AGS2-W09HN': 'HONOR Pad 5 (tablet)',
  'AGS2-AL00HN': 'HONOR Pad 5 (tablet)',
  'JDN2-W09HN': 'HONOR Pad 5 (tablet)',
  'JDN2-AL00HN': 'HONOR Pad 5 (tablet)',
  'AGS3-W09HN': 'HONOR Pad 6 (tablet)',
  'AGS3-AL09HN': 'HONOR Pad 6 (tablet)',
  'AGM3-W09HN': 'HONOR Pad 7 (tablet)',
  'AGM3-AL09HN': 'HONOR Pad 7 (tablet)',
  'HEY-W09': 'HONOR Pad 8 (tablet)',
  'HEY2-W09': 'HONOR Pad 9 (tablet)',
  'HEY2-W19': 'HONOR Pad 9 (tablet)',
  'ROD-W09': 'HONOR Pad 9 Pro (tablet)',
  'ROD-W19': 'HONOR Pad 9 Pro (tablet)',
  'HEY3-W00': 'HONOR Pad 10 (tablet)',
  'HEY3-W10': 'HONOR Pad 10 (tablet)',
  'ROL-W00': 'HONOR Pad 10 Pro (tablet)',
  'ROL-W10': 'HONOR Pad 10 Pro (tablet)',
  'HEY4-W09': 'HONOR Pad 20 (tablet)',
  'HEY4-W19': 'HONOR Pad 20 (tablet)',
  'KRJ-W09': 'HONOR Pad V6 (tablet)',
  'KRJ-AN00': 'HONOR Pad V6 (tablet)',
  'KJR-W09': 'HONOR Pad V6 (tablet)',
  'KRJ2-W09': 'HONOR Pad V7 (tablet)',
  'KRJ2-AN00': 'HONOR Pad V7 (tablet)',
  'BRT-W09': 'HONOR Pad V7 Pro (tablet)',
  'BRT-AN09': 'HONOR Pad V7 Pro (tablet)',
  'ROL-W60': 'HONOR Pad GT (tablet)',
  'ROD2-W69': 'HONOR Pad GT Pro (tablet)',
  'CHG-W60': 'HONOR Pad GT2 Pro (tablet)',
  'AGR-W09HN': 'HONOR Pad X6 (tablet)',
  'AGR-AL09HN': 'HONOR Pad X6 (tablet)',
  'KOB2-W09HN': 'HONOR Pad X7 (tablet)',
  'KOB2-AL00HN': 'HONOR Pad X7 (tablet)',
  'ELN-W09': 'HONOR Pad X8 Pro (tablet)',
  'NDL-W09': 'HONOR Pad X9 (tablet)',
  'NDL-AL00': 'HONOR Pad X9 (tablet)',
  'ELN2-W09': 'HONOR Pad X9 Pro (tablet)',
  'NDL2-W09': 'HONOR Pad X10 (tablet)',
  'ELE2-W00': 'HONOR Pad X10 Pro (tablet)',
  'AGM-W09HN': 'HONOR Pad Z3 (tablet)',
  'AGM-AL09HN': 'HONOR Pad Z3 (tablet)',
  'NDL-W00': 'HONOR Pad Z5a (tablet)',
  'HEY2-AN00': 'HONOR Pad Z7 (tablet)',
  'HDN-W09': 'HONOR Waterplay (tablet)',
  'HDN-L09': 'HONOR Waterplay (tablet)',
  'HDL-W09': 'HONOR Waterplay 8 (tablet)',
  'HDL-AL09': 'HONOR Waterplay 8 (tablet)',
  'GDI-W09': 'HONOR MagicPad (tablet)',
  'ROD2-W09': 'HONOR MagicPad 2 (tablet)',
  'CGA-W00': 'HONOR MagicPad 3 (tablet)',
  'CGL-W00': 'HONOR MagicPad 3 (tablet)',
  'YLP-W00': 'HONOR MagicPad 3 Pro (tablet)',
  'YLE-W09': 'HONOR MagicPad 3 Pro (tablet)',
  'KOB-W09': 'HONOR Pad 2 (tablet)',
  'KOB-AL09': 'HONOR Pad 2 (tablet)',
  'AGS-W09': 'HONOR Pad 2 (tablet)',
  'AGS-AL09': 'HONOR Pad 2 (tablet)',
  'BG2-W09': 'HONOR Pad 2 (tablet)',
  'T1-821w': 'HONOR Pad (tablet)',
  'T1-823L': 'HONOR Pad (tablet)',
  'T1-701u': 'HONOR Pad (tablet)',
  'T1-701ua': 'HONOR Pad (tablet)',
  'BGO-DL09': 'HONOR Pad (tablet)',
  'T1-A21w': 'HONOR Pad note (tablet)',
  'T1-A23L': 'HONOR Pad note (tablet)',
};

// The name a model is sold under, when it is known.
//
// A code can carry more than one name: Honor sells the "Play8T Pro" and the
// "X50i+" under the same code, because they are the same phone sold in
// different markets. Both names are shown, so the person using the app
// finds the phone they are holding.
//
// @param {string} model the code of the model
// @return {string} the name, or nothing when the model is not known
function honorName(model) {
  const clean = (model || '').trim();
  if (!clean) return '';
  const upper = clean.toUpperCase();
  // The codes of the tablets carry a lower case "w" when the phone is the
  // WLAN variant of the model, and that letter is part of the code. So the
  // code is looked up as it was written first, and the capitalised form is
  // only the second try.
  const name = honorModels[clean] || honorModels[upper] || '';
  return Array.isArray(name) ? name.join(' / ') : name;
}

module.exports = { honorModels, honorName };
