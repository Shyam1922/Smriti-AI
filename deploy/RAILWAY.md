# Put Smriti online with Railway

These steps put Smriti online with Sarvam switched off. Reading, adding a book, saving a place and deleting data work, and nothing can use Sarvam credits. Checking an answer and questions about a student's own book need Sarvam. [Part 2](#part-2-switch-sarvam-on) switches Sarvam on later.

Written from [Railway's documentation](https://docs.railway.com), checked again on 27 December 2026. The container was built and tested on a computer that day with the memory of the Trial, 1 GB. It used about 60 MB. The steps haven't been followed on Railway yet, so a button may have a slightly different name.

## Cost

| Plan | Price | Good to know |
|---|---|---|
| Trial | Free: $5 of usage, for up to 30 days | No card needed. The app stops when the credit or the time runs out. The disk holds 0.5 GB |
| Hobby | $5 a month, which includes $5 of usage | Needs a card. More usage costs extra |

Smriti is small, so the included usage should be enough. Check the real figure on Railway's **Usage** page after a day.

A new account can get a **Full** or a **Limited** Trial. A Limited Trial restricts connections to other services, so Sarvam may not work on it. Connecting GitHub starts the check for a Full Trial, and [railway.com/verify](https://railway.com/verify) repeats it.

## Part 1: Go online with Sarvam off

### 1. Create the project

1. Sign in at [railway.com](https://railway.com) with GitHub. If GitHub asks which repositories Railway may use, choose only `Smriti-AI`.
2. Press **New Project**, choose **GitHub repo**, then choose `Smriti-AI`.
3. Choose **Add variables**, not **Deploy Now**. The settings below must come first.

### 2. Add the settings

In the service's **Variables** tab, add these four:

| Name | Value |
|---|---|
| `RAILWAY_DOCKERFILE_PATH` | `/deploy/Dockerfile` |
| `SMRITI_LIVE_CHECKS` | `0` |
| `SMRITI_LIVE_SPEECH` | `0` |
| `SMRITI_LIVE_CHAPTERS` | `0` |

Don't add `SARVAM_API_KEY` yet. Don't add `PORT`, because Railway sets it. The container already sets `SMRITI_DATABASE` and `SMRITI_PAGES`.

### 3. Add the disk

Without this disk, every restart deletes the students' data. When the data reaches 300 MB, Smriti stops accepting new books, so that one visitor can't fill the disk. Everything else keeps working.

1. Right-click the empty space around the service and create a **Volume**.
2. Choose the Smriti service.
3. Set the mount path to `/data`.

### 4. Check the service settings

In the service's **Settings**:

| Setting | Value | Why |
|---|---|---|
| Region | Southeast Asia Metal (Singapore) | The closest to India. Choose it now, because moving the disk later takes the app offline for a while |
| Healthcheck path | `/` | Railway waits until the page opens before it calls the app ready |
| Serverless | Off | The app stays awake, so the first visitor doesn't have to wait |
| Automatic deploys from GitHub | Press **Disable** | A push to GitHub then never changes the online app by itself |

### 5. Deploy

Press **Deploy** at the top of the project. To follow it, open the deployment and then **Build Logs**. The build is finished when the deployment is marked as successful.

### 6. Get the address

1. In **Settings**, open **Networking**, then **Public Networking**, and press **Generate Domain**.
2. Copy the address. It looks like `smriti-ai-production.up.railway.app`.
3. In **Variables**, add `SMRITI_ORIGIN` with `https://` in front of the address and no `/` at the end. For example: `https://smriti-ai-production.up.railway.app`
4. Press **Deploy** again.

Until this is done, the page opens but says "Something went wrong on our side. Please try again later."

### 7. Check it

Open the address on a computer, then on a phone.

| Do this | You should see |
|---|---|
| Open the address | "Read it. Then say it in your own words.", and a lock or `https://` in the address bar |
| Press **Try it with a sample page**, then **Next page**, then **Save** | "Your place is saved on page 2." |
| Reload the page | "Keep reading" |
| In Railway, open the three dots on the deployment and choose **Redeploy**. Wait until it is successful, then reload the page | "Keep reading" again. This shows that the disk works |
| Press **Read**, **Hide the page and ask me** and **Yes, allow both**. Then press **Write instead**, write anything and press **Check my answer** | "This isn’t available right now. Try again in a moment." This is right, because Sarvam is off |
| Go back to the home screen, open **Settings**, press **Delete my data** and confirm | "Your data is deleted" |

If "Keep reading" is missing after the redeploy, check that the mount path is exactly `/data`.

### 8. Set a spending limit

On Hobby, open the workspace's **Usage** page, press **Set Usage Limits** and fill in **Hard limit**. Railway takes the app offline when the limit is reached. This limit covers Railway only, not Sarvam.

## Part 2: Switch Sarvam on

Do this only when all of these are true:

- Every check in Part 1 passed.
- You know how long Sarvam keeps text and recordings, and the permission screen says so. Until then, its details say that Smriti can't say yet how long Sarvam keeps this.
- You accept that anyone with the address can use your Sarvam credits, up to the daily limit.

1. In **Variables**, add `SARVAM_API_KEY`. Paste the key only there, never in a file, a chat or a screenshot.
2. Open the three dots next to it and choose **Seal**. Nobody can read a sealed value again, not even you.
3. Add `SMRITI_APP_DAILY_REQUESTS` with `10` for the first try.
4. Change `SMRITI_LIVE_CHECKS` and `SMRITI_LIVE_SPEECH` to `1`, then press **Deploy**.
5. Answer once by voice, for less than 30 seconds. It is checked when you press **Stop**. Then listen to the feedback. This uses 3 requests, about ₹0.50 in [the last test](../README.md#tested-with-sarvam).
6. To let Sarvam ask about students' own books, also change `SMRITI_LIVE_CHAPTERS` to `1` and press **Deploy**. This has not been tried with Sarvam yet, so test it with a made-up book first. Writing a question uses 1 request.
7. Raise the daily limit when you are happy with it. At 200 requests, a day costs roughly ₹80 before tax if every request reads feedback aloud.

**To switch Sarvam off quickly**, change all three `SMRITI_LIVE_` settings back to `0` and press **Deploy**. Reading keeps working.

## If something goes wrong

| What you see | What to do |
|---|---|
| The build fails | Check `RAILWAY_DOCKERFILE_PATH`, then read the last lines of **Build Logs** |
| "Application failed to respond" | Remove `PORT` if you added it. In **Public Networking**, the port must be the one the app's log shows after "running on" |
| "Something went wrong on our side" on every action | `SMRITI_ORIGIN` isn't exactly the address in the browser |
| A new version is worse than the last one | In **Deployments**, open the three dots on the earlier one and choose **Rollback** |

**To update the app** after a push to GitHub, press Ctrl+K in Railway and choose **Deploy Latest Commit**. The app is offline for a moment, because the disk can only be used by one copy at a time.

**To take the app offline for good**, open the project's **Settings**, then **Danger**, and delete the project. This also deletes the students' data.
