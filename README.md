# The Price Is Right: Live Classroom Game

Students scan a QR code on their iPads, type their guesses, and the answers show up on the teacher's screen. 25 questions in 4 rounds, using real 2026 prices for Valley City, ND:

1. **Closest Without Going Over** (100 pts): eggs, gas, milk, ground beef, a video game, rent, an Xbox, an iPhone, a year at VCSU
2. **Higher or Lower** (100 pts): tap A or B
3. **Add the Tax** (200 pts): Valley City 7.5% sales tax, ND 5% vehicle tax, and tax-free groceries
4. **Showcase Showdown** (500 pts): bid on two big bundles

No accounts, no app installs, and no packages to install. It runs on plain Node.js.

## Put it online (about 10 minutes, one time)

### 1. Make the GitHub repo
1. Go to **github.com/new**, name it `price-is-right`, and click **Create repository**.
2. On the next page, click **uploading an existing file**.
3. Unzip the download and drag **everything inside the folder** (`server.js`, `package.json`, `questions.json`, `render.yaml`, `README.md`, and the `public` and `lib` folders) onto the page.
4. Click **Commit changes**.

### 2. Deploy it on Render
1. Go to **render.com** and sign in with your GitHub account.
2. Click **New +** then **Web Service**, and pick your `price-is-right` repo.
3. Use these settings:
   - **Runtime:** Node
   - **Build command:** leave the default (or type `npm install`)
   - **Start command:** `node server.js`
   - **Instance type:** Free
4. Under **Environment Variables**, add `HOST_PIN` with a PIN only you know (for example `4827`).
5. Click **Deploy**. In a minute or two you'll get a web address like `https://price-is-right-abcd.onrender.com`.

## Running a game

1. **On your iPad:** open `https://YOUR-ADDRESS.onrender.com/host`, type your PIN, and screen share it.
2. **Students:** scan the QR code on the screen (or type the address), enter their first name, and they're in.
3. Tap **Start game**. For each question:
   - Students type a guess or tap A/B. Your screen shows a check mark next to each name that has answered, but not their guesses yet (so nobody copies).
   - Tap **Lock & show guesses** to stop answers and show everyone's guesses.
   - Tap **Reveal the price!** to show the answer. Winners turn green and get points automatically.
   - Tap **Next question**.
4. **Leaderboard** shows the top 10 any time. After the last question you get final scores.
5. **New game** (tap twice) erases everything and starts over for your next class.

### Good to know
- **Wake it up before class.** Render's free plan puts the app to sleep when it hasn't been used for a while, and the first visit can take up to a minute. Open your `/host` page a few minutes before class.
- **Scores live in memory.** If Render restarts the app, the current game is erased. That's fine for a one-period game.
- **Closest without going over:** the highest guess that is not over the price wins; ties all win. If everyone goes over, nobody gets points.
- **Tax answers** must be exact to the cent. Students can type `859.99`, `$859.99`, or `1,288.93`.
- **Changing questions:** edit `questions.json` on GitHub. Render redeploys automatically after you commit.
- Student names are only kept in memory during the game. Ask students to use first names only.

## Run it on your own computer (optional)
```
HOST_PIN=1234 node server.js
```
Then open http://localhost:3000/host. Students on the same Wi-Fi would use your computer's address instead.

## Prices
All prices were checked December 4, 2026. Each question in `questions.json` has a `source` field. Grocery prices: U.S. Bureau of Labor Statistics, October 2026. Rent: Apartments.com, May 2026. House: TopHap, August 2026. Gas: AAA, Dec 4, 2026. Cars: Kelley Blue Book and Cox Automotive. Consoles, phones and games: manufacturer prices. Valley City sales tax 7.5% (5% state + 2.5% city); ND motor vehicle excise tax 5%.

The QR encoder in `lib/qrcode` is Kazuhiko Arase's MIT-licensed QRCode for JavaScript (see `lib/qrcode/LICENSE.txt`).
