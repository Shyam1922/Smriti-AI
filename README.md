# Smriti AI

**Read it. Then say it in your own words.**

[![Smriti AI: read it, then say it in your own words](frontend/screenshots/cover.png)](https://youtu.be/m47RHZJr9EQ)

- **Use it now:** [smriti-ai-production.up.railway.app](https://smriti-ai-production.up.railway.app)
- **Watch the demo:** [72-second video](https://youtu.be/m47RHZJr9EQ)

Smriti AI helps students remember what they read. It hides the page and asks you about it. You answer from memory, by voice or text. It shows which ideas you remembered, gives a hint for the ones you missed, and asks you again later.

Built by Shyam Yadav for the Sarvam Year-End Hackathon, Track 01: Read More Books.

## How to use it

You don't need an account or an installation. Open [the app](https://smriti-ai-production.up.railway.app) on a phone or a computer.

| 1. Start | 2. Answer | 3. Get a hint | 4. Remember it all |
|---|---|---|---|
| <img src="frontend/screenshots/1-start.png" width="200" alt="The first screen, with the buttons Try it with a sample page and Use my own book"> | <img src="frontend/screenshots/2-question.png" width="200" alt="A question under a printed cloth, with a large microphone button"> | <img src="frontend/screenshots/3-hint.png" width="200" alt="Feedback in Hindi: one of two ideas remembered, and a hint for the other"> | <img src="frontend/screenshots/4-remembered.png" width="200" alt="Feedback in Hindi: every idea remembered, and the time of the next review"> |

**Try the sample first:**

1. Press **Try it with a sample page** and read the two short pages.
2. Press **Hide the page and ask me**, then **Yes, allow both**.
3. Press **Listen** to hear the question in one of 11 languages. Then press **Tap and say your answer**, speak, and press **Stop**. You can also press **Write**. If you don’t know, press **I don’t know** to see the answer and go on.
4. If you missed an idea, use the hint and press **Try again**.

**Then use your own book:**

1. Press **Use my own book**. Choose **A PDF file** or **Text I copied**.
2. Choose the pages you want to learn. If they are scans, Sarvam reads them and you can fix a wrong word.
3. Press **Ask me questions**.

Smriti asks you again after 24 hours if you remembered by yourself. If you missed something or looked at the book, it asks after 10 minutes.

You can answer in Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu, English or Hinglish. The feedback comes back in your language, and in Hindi for Hinglish.

Everyone shares a daily limit of Sarvam requests. If it is used up, you can still read, and the questions come back at midnight in India.

## What Sarvam does

| Job | Sarvam product |
|---|---|
| Reads scanned pages | Document AI |
| Writes a question from your page | Sarvam 105B |
| Turns your spoken answer into text | Saaras v4 |
| Checks each idea in your answer | Sarvam Prism |
| Translates the hint | Mayura |
| Reads the question and the feedback aloud | Bulbul v3 |
| Translates the question you listen to, and sums up what you missed | Gemma 4, on Sarvam's API |

A model never has the last word. Smriti's own code checks every reply, decides the result and plans the next review. If a reply doesn't pass the checks, Smriti doesn't show it.

## Run it on your computer

A normal laptop is enough, because the AI models run on Sarvam's servers.

**Quick demo, without an API key.** You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24, or 22.13 or later in version 22.

```sh
git clone https://github.com/Shyam1922/Smriti-AI.git
cd Smriti-AI/frontend
npm ci
npm run dev
```

Open http://localhost:5173. The questions and results are examples, and nothing leaves your computer.

**With the real server and database, still without an API key.** You also need [uv](https://docs.astral.sh/uv/). Stop the demo first. Then run this in the main `Smriti-AI` folder:

```sh
uv run --project backend --locked python -m backend.tests.http.sample_server
```

In a second terminal, in the `frontend` folder:

```sh
npm run dev:practice
```

Open http://localhost:5173 and type your answers. A simple word check stands in for Sarvam here.

**With Sarvam.** You need a Sarvam API key and [Docker](https://docs.docker.com/get-started/get-docker/). [The details page](deploy/DETAILS.md) has the commands and settings, and [the Railway steps](deploy/RAILWAY.md) put Smriti online.

**Run the tests.** They never call Sarvam. Run the first line in the main folder and the second in `frontend`:

```sh
uv run --project backend --locked python -m pytest backend/tests
npm test
```

## Does it work?

| Test on 28 and 29 December 2026 | Result |
|---|---|
| Marking 24 answers in Hindi, Hinglish and English | 23 as expected |
| Marking 18 ideas in the nine newest languages | 18 as expected |
| Translating a hint into those nine languages | 9 of 9 with the right meaning |
| Reading five scans of one clean printed page | Every word right |
| Automated tests | 1075 for the server and 528 for the screens, all passed |

**Not tested yet:** a group of students, noisy places, handwriting, old print and phone photos. Native speakers haven't checked the nine newest languages. [See all results](deploy/DETAILS.md#test-results).

## Your privacy

- Nothing goes to Sarvam before you allow it. You can change this at any time in **Settings**.
- A PDF is read in your browser and never uploaded. For a scan, only pictures of the pages you choose are sent, and Smriti asks every time.
- Everything is deleted 14 days after you last use it, or at once with **Delete my data**.

## Where things are

| Folder | What is in it |
|---|---|
| [frontend](frontend) | The screens: React, TypeScript, Vite and Tailwind CSS. PDFs are read with [pdf.js](https://mozilla.github.io/pdf.js/) |
| [backend](backend) | The server: Python, FastAPI and SQLite. The requests to Sarvam are in [integrations](backend/app/integrations/sarvam) |
| [deploy](deploy) | The container, [the Railway steps](deploy/RAILWAY.md) and [the details page](deploy/DETAILS.md) |
| [contracts](contracts) | The rules the screens and the server agree on, with examples |
| [evals](evals) | One paid test request to Sarvam Prism |

The code is under the [MIT License](LICENSE).
