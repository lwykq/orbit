#!/bin/bash
# Orbit opens this when Claude Code is missing or not signed in. It only runs Anthropic's own program.
find_claude() {
  CLAUDE=""
  for one in "$HOME/.local/bin/claude" "$(command -v claude)" /opt/homebrew/bin/claude /usr/local/bin/claude; do
    if [ -x "$one" ]; then CLAUDE="$one"; return; fi
  done
}
find_claude
if [ -z "$CLAUDE" ]; then
  echo "Getting Claude Code from Anthropic. That takes a minute or two."
  echo
  curl -fsSL https://claude.ai/install.sh | bash
  find_claude
fi
if [ -z "$CLAUDE" ]; then
  echo
  echo "That didn't work. You can get it here instead: https://claude.com/claude-code"
  exit 1
fi
echo
echo "Now sign in. Your browser opens for that."
echo
if "$CLAUDE" auth login; then
  echo
  echo "Done. You can close this window and send your message again."
else
  echo
  echo "The sign-in didn't work. Close this window and try it again."
  exit 1
fi
