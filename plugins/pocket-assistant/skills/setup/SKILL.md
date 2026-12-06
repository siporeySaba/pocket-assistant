---
name: setup
description: אשף הגדרה ראשונית לעוזר האישי בטלגרם. השתמש כשהמשתמש מקליד /pocket-assistant:setup, או מבקש "תגדיר לי את העוזר", "חבר לי בוט טלגרם", "התקנה של העוזר האישי".
---

# אשף הגדרה – עוזר אישי בטלגרם

מטרה: להביא משתמש חדש ממצב "אין כלום" לבוט טלגרם שעונה רק לו ועונה על "מה יש לי היום ביומן".
דבר עם המשתמש בשפה שלו (ברירת מחדל: עברית), צעד אחד בכל פעם, ובדוק כל צעד לפני הבא.

## כללי ברזל
- **לעולם אל תבקש מהמשתמש להדביק טוקן, סיסמה או מפתח בצ'אט, ואל תקליד אותם בשבילו.** הוא מזין אותם בעצמו (ראה שלב 3).
- אל תוריד ואל תתקין תוכנה בלי לומר מה, מאיפה, ולקבל "כן".
- הגישה לבוט תמיד מוגבלת לחשבון של המשתמש בלבד (allowlist).

## שלב 0 – בדיקת סביבה
הרץ ודווח בקצרה:
- מערכת הפעלה (Windows / macOS / Linux).
- `claude --version` – נדרש Claude Code לשורת הפקודה. אם חסר: הצע התקנה רשמית
  - Windows: `irm https://claude.ai/install.ps1 | iex`
  - macOS/Linux: `curl -fsSL https://claude.ai/install.sh | bash`
- `bun --version` – ערוצי טלגרם דורשים Bun. אם חסר: הצע התקנה רשמית
  - Windows: `powershell -c "irm bun.sh/install.ps1 | iex"`
  - macOS/Linux: `curl -fsSL https://bun.sh/install | bash`
- סוג חשבון: Pro/Max/Ultra אישי עובד מיד. Team/Enterprise – בעל הארגון צריך להפעיל Channels בהגדרות הארגון (Claude Code > Channels). אם אינו מנהל, עצור והסבר.
- שאל: "איזה טלפון יש לך – אנדרואיד או אייפון?" ושמור את התשובה לשלבים הבאים.

## שלב 1 – יצירת בוט ב-BotFather (המשתמש עושה בטלפון)
1. בטלגרם, לחפש `@BotFather` (עם וי כחול) ולשלוח `/newbot`.
2. לבחור שם תצוגה, ואז שם משתמש שמסתיים ב-`bot`.
3. BotFather יחזיר טוקן. **לא לשלוח אותו לכאן.** לשמור אותו להעתקה בשלב 4.

## שלב 2 – התקנת ערוץ הטלגרם הרשמי
בתוך `claude` (שורת פקודה):
```
/plugin install telegram@claude-plugins-official
```
בחירת היקף: user. אם נכשל: `/plugin marketplace add anthropics/claude-plugins-official` ולנסות שוב.

## שלב 3 – הזנת הטוקן (המשתמש בעצמו)
שתי דרכים, המשתמש בוחר:
- בתוך `claude`: `/telegram:configure` ואז להדביק את הטוקן **בטרמינל שלו** (לא בצ'אט הזה).
- או להריץ בעצמו בחלון PowerShell: `powershell -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\scripts\set-telegram-token.ps1"` (Windows; הצג לו את הנתיב המלא) שמבקש את הטוקן בשדה מוסתר ושומר ל-`~/.claude/channels/telegram/.env`.

אמת רק שהקובץ קיים ושיש בו שורת `TELEGRAM_BOT_TOKEN=` – **בלי להציג את הערך**.

## שלב 4 – הפעלה וצימוד
1. להפעיל **בחלון PowerShell/טרמינל רגיל, לא בלשונית טרמינל בתוך אפליקציית Claude** (שם שרת הטלגרם לא עולה):
   Windows: `powershell -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\scripts\start-bot.ps1" "<תיקיית עבודה>"`
   (הסקריפט מוסיף את Claude ו-Bun ל-PATH, מנקה משתני סביבה של סשן-ילד ומדלג על שאלת Chrome.)
   אחרים: `claude --no-chrome --channels plugin:telegram@claude-plugins-official`
   בדיקה שהשרת עלה: יש תהליך `bun` רץ.
   בדיקת טוקן בלי להציגו: לקרוא את השורה מה-.env ולקרוא ל-`https://api.telegram.org/bot<token>/getMe` – מצופה `ok:true` ושם הבוט.
2. לשלוח לבוט הודעה פרטית כלשהי – הוא יחזיר קוד צימוד.
3. בטרמינל: `/telegram:access pair <הקוד>`
4. לנעול: `/telegram:access policy allowlist` – מעכשיו רק המשתמש יכול לפקד.
5. **ערוץ הטלגרם רק בבוט:** אם התוסף telegram מופעל לכל המשתמש, כל סשן Claude אחר שפתוח במחשב "גונב" הודעות מהבוט. להפוך ל-false ב-`~/.claude/settings.json` (`"telegram@claude-plugins-official": false`). start-bot.ps1 מפעיל אותו רק בתיקיית הבוט (`.claude/settings.json` שם).
6. פרופיל ותפריט בעברית (רק אחרי הצימוד – התפריט נקבע לצ'אט של המשתמש): `powershell -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}/scripts/setup-bot-profile.ps1"`. אחרי זה לסגור ולפתוח את טלגרם ולהקליד `/` בצ'אט.

## שלב 5 – בדיקה
המשתמש שולח לבוט: "מה יש לי היום ביומן?".
- אם יש מחבר Google Calendar – הבוט עונה עם האירועים.
- אם אין – להסביר איך מחברים מחבר יומן (Connectors ב-claude.ai) ולנסות שוב.

## שלב 6 – ריצה קבועה (Windows)
אחרי שהבדיקה עברה, הצע הפעלה אוטומטית. הסבר לפני: משימה מתוזמנת שמפעילה את הבוט בכל כניסה ל-Windows בחלון ממוזער, מפעילה מחדש אם נסגר, וביטול שינה כשמחובר לחשמל (סוללה לא משתנה).
```
powershell -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}\scripts\install-autostart.ps1" -WorkDir "<תיקיית עבודה>"
```
- בלי שינוי שינה: להוסיף `-NoSleepChange`. להסרה: `-Remove`.
- לפני בדיקה עם `Start-ScheduledTask -TaskName PocketAssistant-TelegramBot` – לסגור כל בוט אחר שרץ (שני בוטים עם אותו טוקן מתנגשים).
- הסבר למשתמש: מחשב כבוי / לפני כניסה ל-Windows / במצב שינה = הבוט לא עונה. הודעות שנשלחו בזמן הזה עשויות להגיע כשהבוט עולה, אבל לא לסמוך על כך לדברים דחופים.

## סיום
סכם למשתמש מה הוגדר, ושהשלבים הבאים הם: ריצה קבועה, ואז חבילת הטלפון (אנדרואיד או אייפון לפי התשובה בשלב 0).
