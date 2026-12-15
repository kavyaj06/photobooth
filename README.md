# strngrs

*somewhere between strangers & something more*

The project has four parts:

1. **`index.html`**: the questionnaire website, rebuilt from the Canva deck. Guests fill it in on their phones and get a 4-character booth code.
2. **`booth/`**: the iPad photo booth. A guest types their code, shoots 4 photos, and sees their match. A 4×6 print comes out with their strip on the left and their match's strip on the right. If the match hasn't shot yet, the right half is a "look for #CODE" card.
3. **`supabase/`**: the database, the compatibility scoring and the mutual 1-to-1 pairing.
4. **`print-agent/`**: a small program for a Mac connected to the printer. It prints every page automatically, with no AirPrint dialog.

```
phones ─► website (GitHub Pages) ─► Supabase ◄─ iPad booth
                                      │ realtime
                         Mac print agent ─► printer
```

## Setup checklist

### 1. Supabase (one time)
1. Create a new project at supabase.com.
2. Apply the schema with the CLI:
   ```sh
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
3. In the SQL editor, run `select booth_key from booth_config;`. Keep the result: it is the booth key the iPad needs.
4. Project Settings → API: copy the **Project URL** and the **anon** key into `js/config.js`. The **service_role** key goes only into `print-agent/.env` on the Mac.

### 2. Website (GitHub Pages)
1. Push this folder to a GitHub repo.
2. Settings → Pages → deploy from the `main` branch, root folder.
3. The questionnaire is at `https://<you>.github.io/<repo>/` and the booth at `…/booth/`.

The camera needs https, so the booth won't work opened from a file.

### 3. Mac + printer
1. Connect the printer (Canon SELPHY CP1500, DNP, etc.) to the Mac and add it in System Settings → Printers.
2. Find its queue name with `lpstat -p` and its paper sizes with `lpoptions -p <name> -l`.
3. Set up and start the agent:
   ```sh
   cd print-agent
   npm install
   cp .env.example .env   # fill in URL, service key, PRINTER, LP_OPTIONS
   npm start
   ```
4. To keep it running all night, edit the paths in `com.strngrs.print.plist` and load it with `launchctl` (instructions are at the top of that file).

### 4. iPad
1. Open `…/booth/` in Safari and allow the camera. Then Share → **Add to Home Screen**, and open it from there.
2. Hold the ⚙ button for about 1 second to open settings. Paste the **booth key**, tap **test**, then **Save**.
3. Settings → Display → Auto-Lock → **Never**.
4. Turn on Settings → Accessibility → **Guided Access**, then triple-click to lock the iPad to the booth.

### 5. On the night
```sh
cd print-agent && npm run pair
```
Run this the night before and again when doors open. It's safe to re-run: anyone who has already shot keeps their match. Anyone who registers late is matched live at the booth.

## How matching works
- **Who can match:** gender and "who would you like to be matched with?" must work for both people.
  - "everyone" accepts anyone.
  - Seeking "prefer not to say" is treated as everyone.
  - Someone whose gender is "prefer not to say" is only matched with people open to everyone.
- **Score:** the 25 statements are compared on the 1–7 scale and grouped into five themes:
  - social energy
  - emotional openness
  - space and independence
  - communication and conflict
  - commitment and pace

  Communication and commitment count a little more.
- **Special cases:**
  - Statement 4 ("easier to connect when the other person initiates") rewards *opposites*, so two people who both wait don't get paired.
  - Statement 22 is a duplicate of 21 in the deck and is ignored.
- **Printed %:** the score is printed as 60–99%.
- **Pairs:** everyone gets exactly one match, and it's mutual.
  - The first of a pair to shoot gets a "your match hasn't arrived yet, look for #CODE" card.
  - The second gets both strips.
- The weights and themes are in `strngrs_compat()` in the migration file.

## Privacy
- Raw answers can never be read from the website or the booth.
- The booth only gets first names, the score, the Instagram handle (only if that person said yes) and strips, and only with the booth key.
