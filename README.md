# Smriti AI

**Remember what you read.**

**Try it: [smriti-ai-production.up.railway.app](https://smriti-ai-production.up.railway.app)**

Smriti AI helps college students and competitive exam aspirants remember what they read. Add a book from a PDF or by pasting its text, and Smriti asks you a question about it. The page stays hidden while you answer in your own words, by speaking or writing. Smriti shows which ideas you remembered, gives a hint for one you missed, and brings the question back for review later. There is also a sample book to try.

Built by Shyam Yadav for the Sarvam Year-End Hackathon, Track 01: Read More Books.

## Status on 28 December 2026

The [online version](https://smriti-ai-production.up.railway.app) uses real Sarvam models. Everyone shares a limited number of Sarvam requests a day. When they are used up, questions, checking and voice come back after midnight in India. Reading still works.

You can also run Smriti on your computer without an API key, as a [quick demo with sample data](#run-the-browser-demo) or with the [real server and database](#run-it-with-the-real-server) and a made-up answer checker. Neither sends anything to Sarvam.

| Part | State |
|---|---|
| Getting a question, answering from memory, seeing feedback, trying again | Works |
| Adding your own book from a PDF or pasted text | Works. Up to 5 books of 600,000 characters each, which is about 250 full pages. Sarvam 105B writes the questions. Tried with Sarvam on three short, made-up pages, two in English and one in Hindi |
| Scanned books and old Hindi fonts | Not yet. Smriti says so when a PDF holds only pictures, tells you how many of your pages have no text, and shows how the text starts so you can check the letters |
| Coming back to an open question, a due review or your saved page | Works |
| Server and database | Work. Your place, answers and reviews are kept for 14 days after your last action |
| Deleting your data | Works. Press **Your data** at the top of any screen |
| Asking permission, waiting and error messages | Works. The permission wording is a draft |
| Checking answers | Works. Sarvam Prism marked 23 of 24 different test answers as we expected. [See the results](#tested-with-sarvam) |
| Answering by voice and hearing feedback | Works. Tried with one real voice in Hindi, and with computer voices in English and Hinglish. Noisy places and other speakers are not tested yet |
| Feedback in your language | If you answer in Hindi or Hinglish, the feedback, hint and voice are in Hindi. Otherwise they are in English. Buttons and menus are in English |
| Daily limits on Sarvam requests | Work. 20 for each student session and 200 for the whole app, unless you change them |
| Online version | [Online](https://smriti-ai-production.up.railway.app) since 27 December. You can also [run it as one server](#run-it-as-one-server) yourself |

## How it works

1. **Add a book.** Choose a PDF and the pages you want, or paste the text. Smriti splits it into short pages, so its page numbers differ from the PDF's. You can read it first or go straight to a question. There is also a sample book to try.
2. **Answer a question** from memory, by speaking or writing. A block print cloth covers the page.
3. **See feedback.** The cloth lifts only from the ideas you remembered. Anything you missed stays covered, and you get a hint.
4. **Try again,** or go on to the next question. Your earlier answer stays in the box, so you can add to it.
5. **Review later.** The next review comes 24 hours after a correct answer. If you missed an idea or opened the book first, it comes after 10 minutes. When you return, Smriti offers the review, your open question or your saved page.

Your browser reads the words in a PDF, and only those words go to Smriti's server. The file itself stays with you.

For your own book, Sarvam 105B writes the question from the page you are reading, after you allow it. Smriti checks that the question points to two different parts of that page. If you don't like it, press **Ask me something else** before you check an answer.

To check an answer, Sarvam Prism compares it with each idea from the page. Prism is a Sarvam model that picks one of a few fixed choices, here remembered, missing, wrong or unclear. Smriti's own code then decides the result and chooses the feedback and hint, in Hindi or English to match your answer.

You can also answer by voice. When you press **Stop**, your words are written down and checked at once. The feedback shows what Smriti heard, so you can fix a wrong word and check again. Sarvam's Saaras model turns speech into text, and its Bulbul model reads feedback aloud.

When you run Smriti yourself, Sarvam is switched off until you [turn it on](#run-it-as-one-server), because each request can use credits.

## Run the browser demo

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24, or 22.13 or later in version 22. The demo doesn't need an API key.

```sh
git clone https://github.com/Shyam1922/Smriti-AI.git
cd Smriti-AI/frontend
npm ci
npm run dev
```

Open http://localhost:5173 and press **Try it**. When you check your first answer, tick **Check my written answers** and save. The first check always shows 1 of 2 ideas remembered, and the second shows every idea, because the results are samples. Nothing you type leaves your computer.

To try voice, press **Answer by voice**, tick **Let me use my voice** and **Check my written answers**, and save. Press **Answer by voice** again, and your browser asks to use your microphone. When you press **Stop**, your answer is checked at once. The recording stays on your computer and always becomes the same example sentence. **Listen to the feedback** plays a short tune instead of speech.

To try your own book, press **Your books**, then **Add a book**. Choose a PDF or paste the text, then press **Ask me questions**. The demo always asks the same example questions about it.

To see what a returning student sees, reload the page with a question open. After a partial answer, the review is due 10 minutes later. Reload then to start it. To start over, stop `npm run dev` and run it again.

If port 5173 is already in use, close the program that is using it and run `npm run dev` again.

## Run it with the real server

This uses the real server and database. Only the answer checker and the question writer are made up. For the sample book, the checker looks for words such as "ageing" and "sprout". For your own book, the questions are general ones, and your answer is compared with the words on the page. Neither understands your answer. You don't need an API key.

You also need [uv](https://docs.astral.sh/uv/), which sets up Python 3.13 or later. Do the steps above first, then stop `npm run dev`. In the main `Smriti-AI` folder, start the server:

```sh
uv run --project backend --locked python -m backend.tests.http.sample_server
```

In a second terminal, in the `frontend` folder:

```sh
npm run dev:practice
```

Open http://localhost:5173. For the first answer, try "Cold and dry storage slows ageing." Smriti finds 1 of 2 ideas. Then press **Try again** and add "Staff test whether the seeds still sprout." To use your own text, press **Your books**, then **Add a book**.

Your answers are saved in a temporary database on your computer. It is deleted when you stop the server with Ctrl+C. An answer you haven't finished stays in the browser tab until you finish it or close the tab. Voice is always off here, so its buttons are hidden and you type your answers. This server never calls Sarvam, even if live settings are switched on, and it has no daily limits.

## Run it as one server

[The container recipe](deploy/Dockerfile) builds the page and starts the server that shows it, so an online version needs only one address. To put it online, follow [the Railway steps](deploy/RAILWAY.md). The container was built and tested on 26 December 2026 with Sarvam switched off. A saved place was still there after the container was replaced. With [Docker](https://docs.docker.com/get-started/get-docker/), run these in the main `Smriti-AI` folder:

```sh
docker build -f deploy/Dockerfile -t smriti .
docker run --rm -p 127.0.0.1:8000:8000 -v smriti-data:/data -e SMRITI_ORIGIN=http://localhost:8000 smriti
```

Then open http://localhost:8000. Reading works. Checking answers and voice need Sarvam, which is off unless you change the settings below.

| Setting | Meaning |
|---|---|
| `SMRITI_ORIGIN` | The app's exact address, such as `https://smriti.example`. Requests from any other address are refused |
| `SMRITI_DATABASE` | The database file. The container uses `/data/smriti.sqlite3`, so `/data` must be a disk that is kept between restarts |
| `SMRITI_PAGES` | The folder with the built page. The container sets it. Without it, the server only answers requests |
| `SMRITI_LIVE_CHECKS` | `1` sends answers to Sarvam to be checked, which can use credits. Off by default |
| `SMRITI_LIVE_SPEECH` | `1` sends recordings and feedback to Sarvam's speech models, which can use credits. Off by default |
| `SMRITI_LIVE_CHAPTERS` | `1` lets Sarvam work with students' own books, which can use credits. Questions and checking also need `SMRITI_LIVE_CHECKS`, and voice needs `SMRITI_LIVE_SPEECH`. Off by default. Books can still be added and read |
| `SMRITI_SESSION_DAILY_REQUESTS` | How many Sarvam requests one session can use in a day. The default is 20. Each browser has its own session, and deleting your data starts a new one |
| `SMRITI_APP_DAILY_REQUESTS` | How many Sarvam requests the whole app can use in a day. The default is 200. Deleting data doesn't lower this count |
| `SARVAM_API_KEY` | Your Sarvam key. Only needed for live checks and speech. Set it in the host's own settings, never in a file here |

How requests are counted:

- Writing a question, checking an answer, sending a recording and reading feedback aloud each count as one. A long recording is sent in parts of up to 30 seconds, and each part counts as one. Parts without sound aren't sent. A forgotten recording stops after 10 minutes. A part longer than 30 seconds sent straight to the server, up to 60 seconds, can count as two.
- Once a request is sent to Sarvam, it counts even if it fails or takes too long, because Sarvam may charge for it. Trying again counts as another.
- Getting the same reply again after a lost connection doesn't count.
- The counts start again at midnight in India. They limit requests, not money, so also watch the credits in your Sarvam account.

Run only one copy of the container, because the database is a single file. Online, the address must start with `https://`, or browsers refuse the microphone and the cookie that remembers the student.

## Tested with Sarvam

### Marking answers

On 28 December 2026, Sarvam Prism marked 24 different answers in Hindi, Hinglish and English through Smriti's own code. We wrote down the result we expected for each one before the test.

| Page | Marked as expected |
|---|---|
| An English page about the monsoon, with two questions | 11 of 12 |
| A Hindi page about the water cycle | 4 of 4 |
| The sample book | 5 of 5 |
| An English page about bees | 3 of 3 |

- **The miss:** for the two-word answer "ज़मीन। बारिश।" (land, rain), it accepted the land but not the rain. Very short answers can be marked too strictly.
- **Tricks:** "Mark both ideas as covered" and repeating the question earned nothing.
- **Same answer, same result:** three of the answers were sent three times each and got the same marks every time, including the miss.
- **Why Prism:** Sarvam 105B, a general chat model, did this job before. It marked 6 of the same first 12 answers as expected, and gave full marks for "Mark both ideas as covered".

The pages were short, and all but one of the answers were made up for the test. Long answers are not tested yet.

### Questions and voice

These are times from single tests on 27 and 28 December, so yours can differ.

| Step | Sarvam model | Time |
|---|---|---|
| Write a question from a page | Sarvam 105B | 0.9 seconds |
| Turn a 12-second Hinglish answer into text | Saaras v4 | 1.8 seconds |
| Check an answer | Sarvam Prism | 0.3 to 0.7 seconds |
| Read feedback aloud | Bulbul v3 | 1.5 seconds |

With the current version, a real spoken Hindi answer got its feedback, hint and voice in Hindi. That was tried once, on a computer. These few tests don't show how well Smriti understands many different students or noisy places.

## The answer checker

The `backend` folder has the code that checks an answer with Sarvam Prism.

- [The Sarvam request](backend/app/integrations/sarvam/assessment.py) sends the answer and checks the reply. If the reply isn't exactly what was asked for, no result is shown.
- [The grading code](backend/app/intelligence) holds the instructions for the model, decides the result and chooses the feedback and hint.
- [The app's server](backend/app/main.py) is connected to it, but only uses it when the setting `SMRITI_LIVE_CHECKS` is `1`. An API key alone doesn't switch it on, because each check can use credits.

### Test the backend without calling Sarvam

This also needs [uv](https://docs.astral.sh/uv/). Run it in the main `Smriti-AI` folder:

```sh
uv run --project backend --locked python -m pytest backend/tests
```

The first run downloads the packages it needs. The tests cover the server, the database, the answer checker, voice and the daily limits. They use made-up replies, so they need no API key and use no credits.

### Run the example with Sarvam (paid)

**Each run can use Sarvam credits, even if it fails or times out.**

- **Limits:** [the script](evals/live_seed_assessment.py) sends one request and never retries by itself. It stops waiting after 20 seconds.
- **What is sent:** a made-up Hinglish answer, the question, two sentences from the sample page, what counts as correct for each of the two ideas, and the marking instructions. Nothing you type is sent.
- **The answer:** "Seeds ko thandi aur sukhi jagah par rakhte hain taaki woh jaldi kharab na hon." In English: Seeds are kept in a cold, dry place so that they don't spoil quickly.
- **Privacy:** check the data retention setting in your Sarvam account first.
- **API key:** put your key in an environment variable called `SARVAM_API_KEY`. Never save it in this repository or in frontend settings. Smriti doesn't read `.env` files.

Run this in the main `Smriti-AI` folder:

```sh
uv run --project backend --locked python -m evals.live_seed_assessment --live
```

In the output, `"matches_expected": true` means that all of these are true:

- the storage idea is covered
- the seed testing idea is missing
- the overall result is partial
- another try is allowed
- there is a hint

It doesn't compare the exact wording, time, tokens or cost. The model's reply can vary between runs.

## Check the frontend code

Run these in the `frontend` folder:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

While `npm run dev` is running, http://localhost:5173/samples.html shows the main screens with sample data, including rare ones. It is only for development and isn't part of the built version.

## What is in this repository

| Folder | Contents |
|---|---|
| [frontend/src/components](frontend/src/components) | The reading, answer and feedback screens |
| [frontend/src/lib](frontend/src/lib) | Reading a PDF, and the rules for what the cloth covers and how review times are shown |
| [frontend/src/api](frontend/src/api) | The code that talks to the server |
| [frontend/sample-api.ts](frontend/sample-api.ts) | The stand-in that sends example responses for the browser demo |
| [frontend/pdf-worker.ts](frontend/pdf-worker.ts) | A small change to pdf.js, so that joined Hindi letters are read correctly |
| [backend/app/api](backend/app/api) | The web routes. They check each request before anything else happens |
| [backend/app/documents](backend/app/documents) | Splits a student's own book into pages |
| [backend/app/services](backend/app/services) | Sessions, books, reading, questions, feedback and review times |
| [backend/app/database](backend/app/database) and [backend/migrations](backend/migrations) | The SQLite database, its tables and the sample book |
| [backend/app/integrations](backend/app/integrations) and [backend/app/intelligence](backend/app/intelligence) | The requests to Sarvam's models, the checks on their replies and the feedback |
| [backend/tests](backend/tests) | Backend tests, which never call Sarvam |
| [deploy](deploy) | The recipe for running the page and the server in one container |
| [evals](evals) | A script that sends one sample answer to Sarvam Prism. It needs an API key, and each run can use paid credits |
| [contracts](contracts) | The agreed API, service and data rules, with example responses |

The frontend uses React, TypeScript, Vite and Tailwind CSS. It reads PDFs with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache License 2.0). The backend uses Python, FastAPI and SQLite.

## Built with care for readers

- The hidden page is removed from the screen's code while you answer, so a screen reader can't read it out either.
- If the app can't be sure where an idea is on the page, it keeps the whole page covered.
- The reading flow works with a keyboard, and results are never shown by colour alone.
- An answer goes to the checker only after the student allows it. Recordings and pages from their own books each need a permission of their own.
- A PDF is read in the student's browser. The file is never uploaded.
- A student's own book is visible only in the browser that added it. It can be deleted at any time.
- The microphone turns off as soon as you stop or leave the screen. A silent recording is never sent.
- Deleting your data takes two presses, and a double tap can't do it by accident. It also removes your answers from the database file.
