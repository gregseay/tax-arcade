# The Tax Arcade

Four tax games for real estate investors, embedded on rei.cpa with Squarespace, plus a Google Sheet scorekeeper that saves high scores and sends players to GoHighLevel.

| Folder | What it is | Squarespace page |
|---|---|---|
| `/` (index.html) | Arcade page: live high score board and the four game cards | rei.cpa/tax-arcade |
| `guess-the-write-off/` | Game 01 | rei.cpa/tax-arcade-guess-the-write-off |
| `reps-challenge/` | Game 02 | rei.cpa/tax-arcade-reps-challenge |
| `depreciation-slots/` | Game 03 | rei.cpa/tax-arcade-depreciation-slots |
| `audit-risk-meter/` | Game 04 | rei.cpa/tax-arcade-audit-risk-meter |
| `banner/` | Homepage banner that links to the arcade | homepage |
| `shared/config.js` | **The only file to edit for links**: booking link, page addresses, scorekeeper URL | |
| `scorekeeper/Code.gs` | Google Apps Script for the scorekeeper Sheet | |

Live files: `https://gregseay.github.io/tax-arcade/` (after GitHub Pages is turned on).

## How a saved score flows

1. A player finishes a game and enters initials and email.
2. The game sends them to the scorekeeper (Google Apps Script web app).
3. The scorekeeper checks the score is possible and the initials are clean, keeps each email's best score per game per month in the Sheet, and forwards the player to the GoHighLevel inbound webhook.
4. The scorekeeper sends back this month's top 10 and the all-time top 3. Only initials and scores ever leave the Sheet.

Boards reset on the 1st of each month (Central time). The all-time top 3 never resets.
Scores: REPS Challenge 0 to 100, Audit Shield 0 to 100, Guess the Write-Off 0 to 1,750, Slot Machine ranks by multiplier (saved as multiplier x 10, shown as 7.6x).

## 1. Scorekeeper (Google Sheet + Apps Script)

1. Create a Google Sheet named **Tax Arcade Scores**.
2. Extensions > Apps Script. Delete the starter code and paste in `scorekeeper/Code.gs`. Save.
3. Project Settings (gear): set the time zone to **(GMT-06:00) Central Time**.
4. In the editor, choose `setup` in the function menu and click Run. Approve the permissions.
5. Project Settings > Script properties > Add: `GHL_WEBHOOK_URL` = the inbound webhook URL from step 2 below.
6. Deploy > New deployment > type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the URL ending in `/exec`.
7. Put that URL in `shared/config.js` as `SCOREKEEPER_URL`.

After any change to Code.gs: Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy. The URL stays the same.

To remove a score, delete its row in the Sheet. To test GHL without playing, run `testGhl` in the editor.

## 2. GoHighLevel workflow

1. Automation > Workflows > Create workflow > Start from scratch. Name it **Tax Arcade Players**.
2. Trigger: **Inbound Webhook**. Copy its URL (this is `GHL_WEBHOOK_URL`). Run `testGhl` in Apps Script so GHL captures a sample.
3. Create contact custom fields (text): **Arcade Initials**, **Arcade Last Game**, **Arcade Best Score**.
4. Action **Create / Update Contact**: Email = `email`, Arcade Initials = `initials`, Arcade Last Game = `game`, Arcade Best Score = `best_score`, Source = `Tax Arcade`.
5. Action **Add Tag**: `arcade_player`.
6. Action **If / Else** on `game_id`: reps, slots, audit, writeoff. Each branch adds its tag: `arcade_reps`, `arcade_slots`, `arcade_audit`, `arcade_writeoff`.
7. Enroll in the nurture sequence you choose (Add to Workflow). Turn off re-entry so repeat players aren't enrolled twice, and skip contacts who are already clients or in another sequence.
8. Publish.

Webhook fields sent: `email`, `initials`, `game`, `game_id`, `score`, `best_score`, `source` (always "Tax Arcade"), `page`.

## 3. GitHub Pages

Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch: `main`, folder `/ (root)` > Save. The site is live a minute later.

## 4. Squarespace pages

Create one page per row of the table above (Not Linked section, so they stay out of the main menu, except the arcade page if you want it in the menu). On each, add a **Code** block with this, changing the `src` and `title`:

```html
<iframe id="arcade-frame" src="https://gregseay.github.io/tax-arcade/reps-challenge/" title="Real Estate Pro Status Challenge" style="width:100%;border:0;height:900px" loading="lazy"></iframe>
<script>
(function(){var f=document.getElementById('arcade-frame');
window.addEventListener('message',function(e){if(e.source===f.contentWindow&&e.data&&e.data.frameHeight){f.style.height=e.data.frameHeight+'px';}});
f.addEventListener('load',function(){f.contentWindow.postMessage('cornerstone:getHeight','*');});})();
</script>
```

The frame grows and shrinks with the game automatically. Links back to rei.cpa open in the full window; partner sites open in a new tab.

Homepage banner: same snippet with `src` set to `https://gregseay.github.io/tax-arcade/banner/` and `height:240px`.

If a page address differs from the table, change it in `shared/config.js`.

## Still to fill in

- `LINKS.book` in `shared/config.js`: the discovery call booking link (currently rei.cpa).
- `SCOREKEEPER_URL` once the Apps Script is deployed. Until then the games run in preview mode and save nothing.
