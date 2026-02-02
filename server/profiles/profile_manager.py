import os

class Profile:
    def __init__(self, name, emoji=None, image=None):
        self.name = name
        self.emoji = emoji
        self.image = image
        self.sid = None  # assigned player

class ProfileManager:
    def __init__(self, profiles_folder):
        self.profiles_folder = profiles_folder
        self.standard_profiles = self.load_standard_profiles()
        self.guest_counter = 1
        self.guest_profiles = []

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
            image_path = os.path.join(guest_path, "profile.png")
            image = image_path if os.path.exists(image_path) else None
            profiles.append(Profile(name="Guest", emoji=emoji, image=image))
        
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
                profiles.append(Profile(name=name, emoji=emoji, image=image))
        
        return profiles


    def get_available_profiles(self):
        return [p for p in self.standard_profiles + self.guest_profiles if p.sid is None]

    def assign_profile(self, profile_name, sid):
        for p in self.standard_profiles + self.guest_profiles:
            if p.name == profile_name and p.sid is None:
                p.sid = sid
                return True
        return False

    def release_profile(self, sid):
        for p in self.standard_profiles + self.guest_profiles:
            if p.sid == sid:
                p.sid = None

    def create_guest_profile(self):
        name = f"Guest {self.guest_counter}"
        self.guest_counter += 1
        base_guest = next((p for p in self.standard_profiles if p.name == "Guest"), None)
        emoji = base_guest.emoji if base_guest else "👤"
        image = base_guest.image if base_guest else None
        p = Profile(name=name, emoji=emoji, image=image)
        self.guest_profiles.append(p)
        return p
