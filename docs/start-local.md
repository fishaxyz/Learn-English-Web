# Start the project on this Mac (command line)

How to run the whole site yourself from the Terminal: the two AI models, Docker, and the apps.

## The short version (every day)

Open **two** Terminal tabs (`Cmd + T` for a new tab).

**Tab 1: the AI models**

```sh
cd ~/Documents/"Claude CODE"/Learn-English-Web
pnpm ai
```

This starts the local AI switcher. It starts the models you chose last time (the first time: Qwen3-14B on port 8400
and Qwen3-4B-Instruct-2507 on port 8401) and prints `ready` for each. Leave this tab open: `Ctrl + C` stops the
switcher and its models. To change models, use the dashboard's **Local AI models** page (see below).

**Tab 2: Docker and the site**

```sh
colima start
cd ~/Documents/"Claude CODE"/Learn-English-Web
pnpm docker:up
```

`pnpm docker:up` builds and starts everything, then waits until it is healthy (the first build takes a few
minutes; later ones are faster). When it ends you're back at the prompt and the site is running.

Then open:

| What                   | Address                             |
| ---------------------- | ----------------------------------- |
| Website (learners)     | http://localhost:3400               |
| Speaking practice      | http://localhost:3400/speaking      |
| Dashboard / CMS        | http://localhost:3401               |
| Switch the AI models   | http://localhost:3401/local-ai      |
| API health check       | http://localhost:4400/health/ready  |

## What each part does

| Part                        | Needed for                                                                 |
| --------------------------- | -------------------------------------------------------------------------- |
| `pnpm ai` (port 8399)       | Starts and stops the models; the dashboard's Local AI models page uses it  |
| Main model (port 8400)      | Speaking questions, sample answers and translations; Writing; vocabulary   |
| Small model (port 8401)     | Writing corrections, chunk translations, Speaking "Build your answer"      |
| Colima                      | The Docker engine on this Mac                                              |
| `pnpm docker:up`            | Database, API, website, dashboard, worker and Writing service              |

The site still opens without the models. Only the AI buttons fail (the page says the job failed).
To save memory, turn off the place you don't need on Local AI models: the 14B uses about 9 GB, a 4B about 3 GB.

## Check that everything is up

```sh
curl -s localhost:8400/v1/models     # main model answers with JSON
curl -s localhost:8401/v1/models     # small model answers with JSON
pnpm docker:ps                       # every service should say "healthy"
```

## Stop everything

```sh
# In Tab 1 (pnpm ai): press Ctrl + C, which stops the models too

cd ~/Documents/"Claude CODE"/Learn-English-Web
pnpm docker:down     # stops the site; your database is kept
colima stop          # stops Docker and gives its memory back to macOS
```

## Switch models (Qwen3-14B, Qwen3-4B-Instruct-2507, Qwen3-4B)

Open **Local AI models** in the dashboard (under AI tools, owners and admins only). There are two places:

- **Main model**, port 8400: Speaking, Writing, vocabulary, the dictionary.
- **Small model**, port 8401: Build your answer, Writing corrections, chunk translations.

Press **Use here** on a model to put it in that place (the old one stops; a 4B loads in about 10 s, the 14B in about
25 s), or **Turn off** to free its memory. A model that isn't on the Mac yet has a **Download** button
(Qwen3-4B: 2.5 GB). The choice is kept: next time `pnpm ai` starts the same models.

The page needs `pnpm ai` running. If it says "The switcher isn't answering", start it in Tab 1.

## Start a model by hand (without the switcher)

Only if you don't want `pnpm ai`. Each command needs its own tab; `Ctrl + C` stops it.

```sh
~/llama.cpp/build/bin/llama-server -m ~/models/Qwen3-14B-Q4_K_M.gguf --alias qwen3-14b \
  --host 127.0.0.1 --port 8400 -ngl 0 --device none -c 8192 --jinja -t 4

~/llama.cpp/build/bin/llama-server -m ~/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf --alias qwen3-4b-2507 \
  --host 127.0.0.1 --port 8401 -ngl 0 --device none -c 8192 --jinja -t 4
```

The Local AI models page still shows these (as "started by hand") and can switch them off.

## Try another branch

Each feature lives on its own Git branch. To see one on the site, switch to it and rebuild:

```sh
cd ~/Documents/"Claude CODE"/Learn-English-Web
git status                          # make sure nothing is left unsaved
git branch                          # list the branches; * marks the current one
git checkout feature/speaking-tabs  # switch (use any branch name)
pnpm docker:up                      # rebuild with that branch's code
```

## Useful commands

| Command                    | What it does                                                         |
| -------------------------- | -------------------------------------------------------------------- |
| `pnpm docker:logs`         | Live output of all services (Ctrl + C to stop watching)              |
| `pnpm docker:ps`           | Status of each service                                               |
| `pnpm docker:seed`         | Sets up the site's topics and labels again (safe to repeat)          |
| `pnpm docker:invite --email you@example.com --role OWNER` | Gives an email access to the dashboard |
| `pnpm docker:trim`         | Gives Docker's unused disk space back to macOS (deletes nothing)     |
| `df -h ~`                  | Shows how much disk space is free                                    |

Signing in to the dashboard on this Mac: the sign-in page shows **Development sign-in** (one click, no password).
Sign-in links also go to `.dev-mailbox/sign-in-links.jsonl` in the project folder instead of email.

## When something goes wrong

| Problem                                                    | Fix                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `colima is not running` / `failed to connect to the docker API` | Run `colima start`, then `pnpm docker:up` again.                                |
| `Port 8399 is busy` when running `pnpm ai`                 | The switcher is already running in another tab (or stop it: `pkill -f local-ai/switch.py`). |
| A model shows **Failed** on the Local AI models page       | Read the lines shown under it, or `~/.english-ai/logs/main.log` (or `small.log`).     |
| An AI job says it failed                                   | The model for it isn't running. Choose one on Local AI models and press the button again. |
| `pnpm docker:up` fails with "no space left on device"      | Free disk space (`df -h ~`), then run `pnpm docker:trim` and try again.               |
| The site looks old after switching branch                  | Run `pnpm docker:up` again; it rebuilds the changed parts.                            |
| A page shows an error                                      | Run `pnpm docker:logs` and look at the last red lines.                                |
| After restarting the Mac                                   | Everything is stopped. Start again from "The short version".                          |
