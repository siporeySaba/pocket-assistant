// Builds "Pocket Assistant.macro" for MacroDroid (import file).
// Usage: node build-macro.js <webhook-identifier> [outFile]
// Class names / fields copied from real MacroDroid exports (see docs).
const fs = require("fs");
const ident = process.argv[2];
if (!ident || !/^[A-Za-z0-9_-]{12,}$/.test(ident)) { console.error("identifier: 12+ chars A-Z a-z 0-9 _ -"); process.exit(1); }
const out = process.argv[3] || "Pocket Assistant.macro";

let n = 0;
const id = () => -(4e15 + Math.floor(Math.random() * 4e15)) - (n++);
const base = (cls, extra) => ({ ...extra, m_SIGUID: id(), m_classType: cls, m_constraintList: [], m_isDisabled: false, m_isOrCondition: false });

const strVar = (name) => ({ dictionary: { entries: [], isArray: false, variableType: 4, type: "Dictionary" }, isActionBlockWorkingVar: false, isLocalVar: true, m_booleanValue: false, m_decimalValue: 0, m_intValue: 0, m_name: name, m_stringValue: "", m_type: 2, supportsInput: false, supportsOutput: true });

const ifAction = (value) => ({
  childrenCollapsed: false, ...base("IfConditionAction", {}),
  m_constraintList: [base("MacroDroidVariableConstraint", {
    checkCase: false, enableRegex: false, m_booleanValue: false, m_doubleValue: 0, m_intCompareVariable: false,
    m_intGreaterThan: false, m_intLessThan: false, m_intNotEqual: false, m_intValue: 0,
    m_stringComparisonType: 0, m_stringEqual: true, m_stringValue: value, m_variable: strVar("action"),
  })],
});
const endIf = () => base("EndIfAction", {});

const T = { AUTO: 0, STRING: 1, BOOLEAN: 2, INT: 3 };
const intent = (action, extras, { data = "", pkg = "" } = {}) => {
  const o = { EXTRA_TYPE_AUTO: 0, EXTRA_TYPE_BOOLEAN: 2, EXTRA_TYPE_DOUBLE: 6, EXTRA_TYPE_FLOAT: 5, EXTRA_TYPE_INT: 3, EXTRA_TYPE_LONG: 4, EXTRA_TYPE_STRING: 1,
    m_action: action, m_className: "", m_data: data, m_flags: 268435456, m_mimeType: "", m_packageName: pkg, m_target: "Activity" };
  for (let i = 1; i <= 6; i++) { const e = extras[i - 1] || ["", 0, ""]; o[`m_extra${i}Name`] = e[0]; o[`m_extra${i}Type`] = e[1]; o[`m_extra${i}Value`] = e[2]; }
  return base("SendIntentAction", o);
};
const toast = (text) => base("ToastAction", { cancelPrevious: false, m_backgroundColor: -14606047, m_displayIcon: false, m_duration: 0, m_horizontalPosition: 0, m_imageName: "launcher_no_border", m_imagePackageName: "com.arlosoft.macrodroid", m_imageResourceName: "launcher_no_border", m_messageText: text, m_position: 0, m_textColor: -1, m_tintIcon: false, maintainSpaces: false, useTextOnly: true });
// optionInt: 0 play/pause, 1 previous, 2 next, 3 play, 4 pause, 5 stop (locale-independent). sendMediaPlayerCommands = AudioManager media key to the active player.
const media = (opt, optionInt) => base("ControlMediaAction", { m_applicationName: "", m_option: opt, optionInt, m_packageName: null, m_sendMediaPlayerCommands: true, m_simulateMediaButton: false });
const volumeAll100 = () => base("SetVolumeAction", { m_forceVibrateOff: true, m_streamIndexArray: Array(8).fill(true), m_streamVolumeArray: Array(8).fill(100), m_variables: Array(8).fill(null), m_volume: -1, setInForeground: false, varDictionaryKeys: Array(8).fill(null) });
const sound = () => base("PlaySoundAction", { audioStream: 0, m_selectedIndex: 8, specifyAudioStream: false, waitToFinish: false, m_filePath: "Arcturus" });

const A = "android.intent.extra.alarm.";
const actions = [
  ifAction("test"), toast("העוזר מחובר ✅"), endIf(),
  ifAction("alarm"), intent("android.intent.action.SET_ALARM", [[A + "HOUR", T.INT, "{lv=p1}"], [A + "MINUTES", T.INT, "{lv=p2}"], [A + "MESSAGE", T.STRING, "{lv=p3}"], [A + "SKIP_UI", T.BOOLEAN, "true"]]), toast("⏰ {lv=p1}:{lv=p2}"), endIf(),
  ifAction("timer"), intent("android.intent.action.SET_TIMER", [[A + "LENGTH", T.INT, "{lv=p1}"], [A + "MESSAGE", T.STRING, "{lv=p3}"], [A + "SKIP_UI", T.BOOLEAN, "true"]]), endIf(),
  ifAction("music"), intent("android.media.action.MEDIA_PLAY_FROM_SEARCH", [["query", T.STRING, "{lv=p1}"], ["android.intent.extra.focus", T.STRING, "vnd.android.cursor.item/*"]], { pkg: "com.google.android.apps.youtube.music" }), endIf(),
  ifAction("media_play"), media("Play", 3), endIf(),
  ifAction("media_pause"), media("Pause", 4), endIf(),
  ifAction("media_next"), media("Next", 2), endIf(),
  ifAction("media_previous"), media("Previous", 1), endIf(),
  ifAction("find"), volumeAll100(), sound(), toast("📱 כאן!"), endIf(),
];

const macro = {
  disabledTimestamp: 0, exportedActionBlocks: [], forceEvenIfNotEnabledTimestamp: 0, isActionBlock: false, isBeingImported: false,
  isClonedInstance: false, isExtra: false, isFavourite: false, lastEditedTimestamp: Date.now(),
  localVariables: ["action", "p1", "p2", "p3"].map(strVar),
  m_GUID: id(), m_actionList: actions, m_category: "Pocket Assistant", m_constraintList: [], m_description: "Commands from the Claude Telegram assistant",
  m_descriptionOpen: false, m_enabled: true, m_excludeLog: false, m_headingColor: 0, m_isOrCondition: false, m_name: "Pocket Assistant",
  m_triggerList: [base("WebHookTrigger", { identifier: ident })],
};
fs.writeFileSync(out, JSON.stringify({ macro, macroExportVersion: 1 }));
console.log("Wrote " + out);
