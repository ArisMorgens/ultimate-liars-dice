# Custom Profiles

Add a folder here to create a custom profile. The folder name becomes the profile name shown in-game.

```
custom/
└── YourName/
    ├── avatar.png          ← any image file: .png, .jpg, .webp, or .svg
    ├── emotes.json         ← in-game emote phrases (optional)
    └── celebration.mp4     ← any .mp4 file (optional)
```

## Files

**Image file**: Any `.png`, `.jpg`, `.webp`, or `.svg` file in the folder is used as the avatar. Square crop recommended.

**`emotes.json`**: Up to 4 phrases shown as buttons when you click your avatar during a game. Keys are button labels, values are the messages sent.

```json
{
  "Greetings": "Greetings everyone!",
  "Well Played": "You played well!",
  "Oops": "Oops, a mistake...",
  "Threaten": "I will crush you!"
}
```

**`.mp4` file**: Any `.mp4` file in the folder is used as the victory video. Short videos are recommended. If multiple files exist, one of them will be used at random.

## Notes

- Profile folders are gitignored - your personal profiles stay local and are never pushed to the repo.
- The game picks up new profiles on restart (no code changes needed).
