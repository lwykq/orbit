<p align="center">
  <img src="pictures/icon.png" width="110" alt="Orbit, a glowing ring around a black hole">
</p>

<h1 align="center">Orbit</h1>

<p align="center">All your Claude chats as a galaxy around a black hole, and you can keep chatting in there.<br>by lwykq</p>

<p align="center">
  <a href="https://github.com/lwykq/orbit/releases/latest/download/Orbit-Setup.exe"><b>Download for Windows</b></a> · <a href="https://github.com/lwykq/orbit/releases/latest/download/Orbit.dmg"><b>Download for Mac</b></a>
</p>

<p align="center"><sub>The Mac download is being built right now. If it isn't there yet, try it again a bit later.</sub></p>

<p align="center"><a href="https://t.me/lwykqs">Telegram</a> · <a href="https://www.youtube.com/@lwykq">YouTube</a></p>

<p align="center"><img src="pictures/galaxy.webp" width="800" alt="The galaxy flies out of the black hole. Every group of chats has its own color."></p>

Every star is a chat, and every color is a project. Click a star, look at what you did, and just keep talking.

It's free. If you like it, give it a star at the top of this page. That helps other people find it.

The chats in the pictures are made up.

## What you can do in it

- **Chat.** It runs the normal Claude Code on your computer with your own account. If Claude wants to do something there, it asks you first, like always.
- **Projects.** Give each one a color, its own instructions, files and a to-do list. Drag a chat onto a project to move it there. The sections you made in the Claude app are already in there.
- **Right-click everything.** Rename a chat, move it, pin it, go on in a copy, see what changed in your files, save it, archive it or delete it. It works on stars, names, projects and messages.
- **Pick what you need** under the message box: the folder, the model, how long Claude thinks, and if it asks first or only makes a plan.
- **Add files and pictures** with the plus, by dropping them in or by pasting them. Type `/` for your commands and skills.
- **Tools.** Connectors, plugins, skills, tasks that run at a set time, what Claude should know about you, and how much of your plan is left.
- **Find old chats** with the search. It also looks through what you wrote in them.
- **Open Home**, the black hole. It shows which chats wait for you, how many tokens you used and when you work the most.
- **Watch it grow** from your first chat until today. Press **T**.

| | |
|---|---|
| ![A chat next to its star. Claude asks before it runs something.](pictures/chat.jpg) | ![Home with the tokens, the calendar and the chats that wait](pictures/home.jpg) |
| ![A project with a to-do list, and all projects on the left](pictures/project.jpg) | ![The tools with the connectors](pictures/tools.jpg) |

## Does it use tokens?

Looking around doesn't. The galaxy, the search and all the numbers are made on your computer from files that are already there. Only chatting uses your plan, just like in Claude Code. Tasks you plan under **Schedule** are chats too, and a project's instructions are read along in its chats, so keep them short.

## Install

It works on Windows 10 and 11, and on a Mac with macOS 13.5 or newer (Apple chip or Intel).

### Windows

1. [Download Orbit-Setup.exe](https://github.com/lwykq/orbit/releases/latest/download/Orbit-Setup.exe) and double-click it. You'll probably see [a blue warning](#the-blue-warning). Click **More info** and then **Run anyway**.
2. That's it. It opens by itself, and there's an icon on your desktop.

### Mac

1. [Download Orbit.dmg](https://github.com/lwykq/orbit/releases/latest/download/Orbit.dmg), open it and drag **Orbit** onto **Applications**.
2. Open Orbit. Your Mac says that Apple couldn't check it. Click **Done**.
3. Open **System Settings**, go to **Privacy & Security**, scroll down and click **Open Anyway** next to Orbit. You only do this once.

Your Mac asks that because Apple only checks apps of people who pay for a developer account, and I don't have one. Only do it if you got the file from this page. If your Mac says the app **contains malware**, don't open it, delete it and [tell me](https://github.com/lwykq/orbit/issues).

### After that

If you already use Claude Code, your chats are there right away. If you don't, you see a made-up galaxy first. When you send your first message, there's a button that gets Claude Code from Anthropic and opens the sign-in in your browser.

For chatting you need a paid Claude plan or API credit, because Claude Code needs that.

### The blue warning

![Windows protected your PC](pictures/warning.png)

It doesn't mean Windows found a virus. It means Windows doesn't know who made this, and small projects get that a lot. Only click **Run anyway** if you got the file from this page.

If Windows says it found a **virus** or a **threat**, that's something else. Don't start it, delete the file and [tell me](https://github.com/lwykq/orbit/issues).

If it says **Smart App Control** blocked it, it can't run on your PC yet. Don't turn that off just for this.

## Is it safe?

- It reads your chats on your computer, and it sends them nowhere. When you chat, Claude Code talks to Anthropic, the same as without this app. Connectors talk to the apps you connect, and plugins come from the shops Claude Code knows.
- You sign in with Anthropic's own program and in your own browser. Orbit never sees your password and doesn't save your login.
- Deleting asks you first and uses the Recycle Bin (on a Mac the Trash), so you can get a chat back.
- Your names, projects, pins, planned tasks and the files you add are saved in `%LOCALAPPDATA%\lwykq\Orbit`, on a Mac in `~/Library/Application Support/lwykq/Orbit`.
- Under **Tools** you change the real settings of Claude Code: connectors, plugins, skills and `CLAUDE.md`. It only changes what you click, and it keeps a copy of the old `CLAUDE.md`.
- It needs no admin rights.
- All the code is on this page, and GitHub builds both downloads from it.

Claude can change files and run commands on your computer if you let it. Read what it asks before you click yes, and be careful with the mode **Edit without asking**.

With the [GitHub CLI](https://cli.github.com) you can check that GitHub made your file from this code:

```
gh attestation verify Orbit-Setup.exe --repo lwykq/orbit
gh attestation verify Orbit.dmg --repo lwykq/orbit
```

That proves where the file comes from. It doesn't prove that the code has no mistakes.

## Good to know

- It shows the chats from Claude Code: the terminal, your editor and the Code tab of the Claude app. Normal chats from claude.ai or your phone aren't on your computer, so they can't be in here.
- New names, projects and pins only count in Orbit. If you delete a chat from the Claude app, its name stays in the list there until you delete it there too.
- Use a chat in one window at a time. If it's open somewhere else, Orbit tells you.
- Planned tasks only run while Orbit is open. If it was closed at that time, the task is left out until the next time.
- Projects from claude.ai are online, so what you write in them there can't be in here. The side windows of the Claude app aren't in here either. You can use both, they have the same Claude Code chats.
- If your computer can't keep up, it lowers the picture quality by itself. The pause button stops the turning.

## What isn't tested yet

I use it on Windows 11 with a normal graphics card, and there are automatic tests. These things could still have mistakes:

- a Mac with an Apple chip, and any real Mac on a desk. GitHub's Intel Macs build it, run the tests and open it
- Windows 10
- slow laptops
- more than a few hundred chats
- chatting with an API key instead of a plan
- signing in to a connector and getting a new plugin from inside Orbit

If something is wrong, open an [issue](https://github.com/lwykq/orbit/issues) and tell me what happened.

## Removing it

On Windows, remove it in the settings under **Apps**. On a Mac, drag Orbit from **Applications** to the Trash, and also the folder `~/Library/Application Support/lwykq/Orbit` if you want everything gone. Your chats stay, they belong to Claude Code.

## Build it yourself

You need [Node](https://nodejs.org). Download the code. On Windows, double-click `build.cmd`, then it's in `out\app`. On a Mac, run `bash build-mac.sh`, then it's `out/Orbit.dmg`. `node --test tests/` runs the tests.

## More from me

- [Maximus Orbit](https://github.com/lwykq/maximus-orbit), a black hole that lives on your screen and does stuff on your PC. It matches Orbit
- [Culprit](https://github.com/lwykq/culprit), your PC lags and it tells you who did it
- [Maximus](https://github.com/lwykq/maximus), a penguin that sits on your screen and does stuff on your PC
- [Whenever](https://github.com/lwykq/whenever), type one sentence and your PC does it from then on

## Rights

Free to download and use, also at school or work, and you can change your own copy. Please don't upload it somewhere else or sell it. The details are in [LICENSE](LICENSE).

This is a fan project. It isn't made by Anthropic and has nothing to do with them. Claude and Claude Code belong to Anthropic, and their own terms count when you use them.
