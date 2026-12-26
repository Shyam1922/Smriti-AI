# Smriti AI

**Remember what you read.**

Smriti AI helps college students and competitive exam aspirants remember what they read. You read a page, hide it, and explain it in your own words. Smriti shows which ideas you remembered, gives a hint for one you missed, and brings the question back for review later.

Built by Shyam Yadav for the Sarvam Year-End Hackathon, Track 01: Read More Books.

## Status on 26 December 2026

You can try the reading flow with sample data. The app does not check real answers yet and sends nothing to Sarvam. The answer checker is separate for now. It has graded one made-up Hinglish answer with Sarvam 105B.

| Part | State |
|---|---|
| Read a page, hide it, answer, see feedback, try again | Works with sample data |
| Coming back to an open question, a due review or your saved page | Works with sample data |
| Client for the planned API | The reading flow uses it for every step. Until the backend server exists, the development server replies with example responses |
| Asking permission, waiting and error messages | Works. The permission wording is a draft |
| Checking answers with Sarvam 105B | Built for the sample question and tried once. Not connected to the app yet |
| Backend server and saved reviews | Not built yet |
| Answering by voice and hearing feedback | Not built yet |

## How it works

1. **Read** a short page.
2. **Hide it and answer** a question from memory. A block print cloth covers the page.
3. **See feedback.** The cloth lifts only from the ideas you remembered. Anything you missed stays covered, and you get a hint.
4. **Try again.** Your earlier answer stays in the box, so you can add to it.
5. **Review later.** The next review comes 24 hours after a correct answer. If you missed an idea or opened the book first, it comes after 10 minutes. When you return, Smriti offers the review, your open question or your saved page.

To check an answer, Sarvam 105B judges each idea against the book. Smriti's own code then decides the result and chooses the feedback and hint. Sarvam's models are also planned for turning speech into text and reading feedback aloud.

## Run it on your computer

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24, or 22.12 or later in version 22. You don't need an API key.

```sh
git clone https://github.com/Shyam1922/Smriti-AI.git
cd Smriti-AI/frontend
npm ci
npm run dev
```

Open http://localhost:5173 and press **Next page**, then **Hide the page and answer**. When you check your first answer, tick **Check my written answers** and save. The first check always shows 1 of 2 ideas remembered, and the second shows every idea, because the results are samples. Nothing you type leaves your computer.

To see what a returning student sees, reload the page with a question open. After a partial answer, the review is due 10 minutes later. Reload then to start it. To start over, stop `npm run dev` and run it again.

If port 5173 is already in use, close the program that is using it and run `npm run dev` again.

## Check the code

Run these in the `frontend` folder:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

The built version needs the backend, so use `npm run dev` to try the app for now.

## What is in this repository

| Folder | Contents |
|---|---|
| [frontend/src/components](frontend/src/components) | The reading, answer and feedback screens |
| [frontend/src/lib](frontend/src/lib) | The rules for what the cloth covers and how review times are shown |
| [frontend/src/api](frontend/src/api) | The client for the planned API |
| [frontend/sample-api.ts](frontend/sample-api.ts) | The stand-in that sends example responses during development |
| [backend/app](backend/app) | The answer checker: the request to Sarvam 105B, the checks on its reply and the feedback |
| [backend/tests](backend/tests) | Backend tests, which never call Sarvam |
| [evals](evals) | A script that sends one sample answer to Sarvam 105B. It needs an API key, and each run can use paid credits |
| [contracts](contracts) | The agreed API, service and data rules, with example responses |

The frontend uses React, TypeScript, Vite and Tailwind CSS.

## Built with care for readers

- The hidden page is removed from the screen's code while you answer, so a screen reader can't read it out either.
- If the app can't be sure where an idea is on the page, it keeps the whole page covered.
- The reading flow works with a keyboard, and results are never shown by colour alone.
