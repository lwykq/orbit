<p align="center">
  <img src="pictures/icon.png" width="110" alt="Galaxy Brain, a glowing ring around a black hole">
</p>

<h1 align="center">Galaxy Brain</h1>

<p align="center">All your Claude chats as a galaxy around a black hole, and you can keep chatting in there.<br>by lwykq</p>

<p align="center">
  <a href="https://github.com/lwykq/galaxy-brain/releases/latest/download/Galaxy-Brain-Setup.exe"><b>Download for Windows</b></a>
</p>

<p align="center"><a href="https://t.me/lwykqs">Telegram</a> · <a href="https://www.youtube.com/@lwykq">YouTube</a></p>

<p align="center"><img src="pictures/galaxy.webp" width="800" alt="The galaxy flies out of the black hole. Every group of chats has its own color."></p>

Every star is a chat, and every color is a project. Click a star, look at what you did, and just keep talking.

It's free. If you like it, give it a star at the top of this page. That helps other people find it.

The chats in the pictures are made up.

## What you can do in it

- **Chat.** It runs the normal Claude Code on your PC with your own account. If Claude wants to do something on your PC, it asks you first, like always.
- **Right-click everything.** Rename a chat, move it to another group, pin it, go on in a copy, archive it or delete it. It works on stars, names, groups and messages.
- **Pick what you need** under the message box: the folder, the model, how long Claude thinks, and if it asks first or only makes a plan.
- **Add files and pictures** with the plus, by dropping them in or with Ctrl+V. Type `/` for your commands and skills.
- **Find old chats** with the search. It also looks through what you wrote in them.
- **Open Home**, the black hole. It shows which chats wait for you, how many tokens you used and when you work the most.
- **Watch it grow** from your first chat until today. Press **T**.

| | |
|---|---|
| ![A chat next to its star. Claude asks before it runs something.](pictures/chat.jpg) | ![Home with the tokens, the calendar and the chats that wait](pictures/home.jpg) |

## Does it use tokens?

Looking around doesn't. The galaxy, the search and all the numbers are made on your PC from files that are already there. Only chatting uses your plan, just like in Claude Code.

## Install

You need Windows 10 or 11.

1. [Download Galaxy-Brain-Setup.exe](https://github.com/lwykq/galaxy-brain/releases/latest/download/Galaxy-Brain-Setup.exe) and double-click it. You'll probably see [a blue warning](#the-blue-warning). Click **More info** and then **Run anyway**.
2. That's it. It opens by itself, and there's an icon on your desktop.

If you already use Claude Code, your chats are there right away. If you don't, you see a made-up galaxy first. When you send your first message, there's a button that gets Claude Code from Anthropic and opens the sign-in in your browser.

For chatting you need a paid Claude plan or API credit, because Claude Code needs that.

### The blue warning

![Windows protected your PC](pictures/warning.png)

It doesn't mean Windows found a virus. It means Windows doesn't know who made this, and small projects get that a lot. Only click **Run anyway** if you got the file from this page.

If Windows says it found a **virus** or a **threat**, that's something else. Don't start it, delete the file and [tell me](https://github.com/lwykq/galaxy-brain/issues).

If it says **Smart App Control** blocked it, it can't run on your PC yet. Don't turn that off just for this.

## Is it safe?

- It reads your chats on your PC, and it sends them nowhere. When you chat, Claude Code talks to Anthropic, the same as without this app.
- You sign in with Anthropic's own program and in your own browser. Galaxy Brain never sees your password and doesn't save your login.
- Deleting asks you first and uses the Recycle Bin, so you can get a chat back.
- Your names, groups, pins and the files you add are saved in `%LOCALAPPDATA%\Galaxy Brain`. It doesn't change the files of the Claude app.
- It needs no admin rights.
- All the code is on this page, and GitHub builds the download from it.

Claude can change files and run commands on your PC if you let it. Read what it asks before you click yes, and be careful with the mode **Edit without asking**.

With the [GitHub CLI](https://cli.github.com) you can check that GitHub made your file from this code:

```
gh attestation verify Galaxy-Brain-Setup.exe --repo lwykq/galaxy-brain
```

That proves where the file comes from. It doesn't prove that the code has no mistakes.

## Good to know

- It shows the chats from Claude Code: the terminal, your editor and the Code tab of the Claude app. Normal chats from claude.ai or your phone aren't on your PC, so they can't be in here.
- New names, groups and pins only count in Galaxy Brain. If you delete a chat from the Claude app, its name stays in the list there until you delete it there too.
- Use a chat in one window at a time. If it's open somewhere else, Galaxy Brain tells you.
- Connectors, scheduled tasks and the side windows of the Claude app aren't in here. Use both, they have the same chats.
- If your PC gets warm, it lowers the picture quality by itself. The pause button stops the turning.

## What isn't tested yet

I use it on Windows 11 with a normal graphics card, and there are automatic tests. These things could still have mistakes:

- Windows 10
- slow laptops
- more than a few hundred chats
- chatting with an API key instead of a plan

If something is wrong, open an [issue](https://github.com/lwykq/galaxy-brain/issues) and tell me what happened.

## Removing it

Remove it in the Windows settings under **Apps**. Your chats stay, they belong to Claude Code.

## Build it yourself

You need [Node](https://nodejs.org). Download the code and double-click `build.cmd`. Then it's in `out\app`. `node --test tests/` runs the tests.

## More from me

- [Culprit](https://github.com/lwykq/culprit), your PC lags and it tells you who did it
- [Maximus](https://github.com/lwykq/maximus), a penguin that sits on your screen and does stuff on your PC
- [Whenever](https://github.com/lwykq/whenever), type one sentence and your PC does it from then on

## Rights

Free to download and use, also at school or work, and you can change your own copy. Please don't upload it somewhere else or sell it. The details are in [LICENSE](LICENSE).

This is a fan project. It isn't made by Anthropic and has nothing to do with them. Claude and Claude Code belong to Anthropic, and their own terms count when you use them.
