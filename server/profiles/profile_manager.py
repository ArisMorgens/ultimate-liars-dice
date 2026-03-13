import os
import random

class Profile:
    def __init__(self, name, emoji=None, image=None, color=None, celebration=None):
        self.name = name
        self.emoji = emoji
        self.image = image
        self.color = color
        self.celebration = celebration
        self.sid = None  # assigned player

class ProfileManager:
    def __init__(self, profiles_folder):
        self.profiles_folder = profiles_folder
        self.standard_profiles = self.load_standard_profiles()
        self.guest_counter = 1
        self.guest_profiles = []

    def pick_guest_color(self):
        palette = [
            "#22c55e",  # green
            "#3b82f6",  # blue
            "#a855f7",  # purple
            "#f97316",  # orange
            "#ef4444",  # red
            "#14b8a6",  # teal
            "#f59e0b",  # amber
            "#e11d48",  # rose
            "#6366f1",  # indigo
            "#10b981",  # emerald
        ]
        return palette[(self.guest_counter - 1) % len(palette)]

    def load_standard_profiles(self):
        profiles = []
        
        # Load Guest profile from root if it exists
        guest_path = os.path.join(self.profiles_folder, "Guest")
        if os.path.isdir(guest_path):
            emoji = None
            emoji_path = os.path.join(guest_path, "emoji.txt")
            if os.path.exists(emoji_path):
                with open(emoji_path, "r", encoding="utf-8") as f:
                    emoji = f.read().strip()
            svg_path = os.path.join(guest_path, "guest-avatar.svg")
            image_path = os.path.join(guest_path, "profile.png")
            if os.path.exists(svg_path):
                image = svg_path
            else:
                image = image_path if os.path.exists(image_path) else None
            celebration_path = os.path.join(guest_path, "celebration.mp4")
            celebration = celebration_path if os.path.exists(celebration_path) else None
            profiles.append(Profile(name="Guest", emoji=emoji, image=image, celebration=celebration))
        
        # Load custom profiles from custom/ folder
        custom_folder = os.path.join(self.profiles_folder, "custom")
        if os.path.isdir(custom_folder):
            for name in os.listdir(custom_folder):
                folder_path = os.path.join(custom_folder, name)
                if name.startswith("__") or not os.path.isdir(folder_path):
                    continue  # skip __pycache__ and files
                # read optional image and emoji
                image_path = os.path.join(folder_path, "profile.png")
                emoji_path = os.path.join(folder_path, "emoji.txt")
                emoji = None
                if os.path.exists(emoji_path):
                    with open(emoji_path, "r", encoding="utf-8") as f:
                        emoji = f.read().strip()
                image = image_path if os.path.exists(image_path) else None
                celebration_path = os.path.join(folder_path, "celebration.mp4")
                celebration = celebration_path if os.path.exists(celebration_path) else None
                profiles.append(Profile(name=name, emoji=emoji, image=image, celebration=celebration))
        
        return profiles


    def get_available_profiles(self):
        return [p for p in self.standard_profiles + self.guest_profiles if p.sid is None]

    def assign_profile(self, profile_name, sid):
        # Check if it's a standard or guest profile
        for p in self.standard_profiles + self.guest_profiles:
            if p.name == profile_name and p.sid is None:
                p.sid = sid
                return True
        # If not found, treat as custom: create and assign if not taken
        if any(p.name == profile_name for p in self.standard_profiles + self.guest_profiles):
            return False  # Already taken
        # Create a new custom profile
        p = Profile(name=profile_name)
        p.sid = sid
        self.guest_profiles.append(p)
        return True

    def release_profile(self, sid):
        for p in self.standard_profiles + self.guest_profiles:
            if p.sid == sid:
                p.sid = None

    def release_profile_by_name(self, name):
        for p in self.standard_profiles + self.guest_profiles:
            if p.name == name:
                p.sid = None
                return

    def create_guest_profile(self):
        name = f"Guest {self.guest_counter}"
        self.guest_counter += 1
        base_guest = next((p for p in self.standard_profiles if p.name == "Guest"), None)
        emoji = base_guest.emoji if base_guest else "👤"
        image = base_guest.image if base_guest else None
        celebration = base_guest.celebration if base_guest else None
        color = self.pick_guest_color()
        p = Profile(name=name, emoji=emoji, image=image, color=color, celebration=celebration)
        self.guest_profiles.append(p)
        return p
