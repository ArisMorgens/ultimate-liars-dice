import os
import random

IMAGE_EXTENSIONS = (".svg", ".png", ".jpg", ".jpeg", ".webp")

def _find_file(folder, extensions):
    for ext in extensions:
        for fname in os.listdir(folder):
            if fname.lower().endswith(ext):
                return os.path.join(folder, fname)
    return None

def _find_all_files(folder, extensions):
    return [
        os.path.join(folder, fname)
        for fname in os.listdir(folder)
        if any(fname.lower().endswith(ext) for ext in extensions)
    ]

class Profile:
    def __init__(self, name, image=None, color=None, celebrations=None):
        self.name = name
        self.image = image
        self.color = color
        self.celebrations = celebrations or []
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
            image = _find_file(guest_path, IMAGE_EXTENSIONS)
            celebrations = _find_all_files(guest_path, (".mp4",))
            profiles.append(Profile(name="Guest", image=image, celebrations=celebrations))

        # Load custom profiles from custom/ folder
        custom_folder = os.path.join(self.profiles_folder, "custom")
        if os.path.isdir(custom_folder):
            for name in os.listdir(custom_folder):
                folder_path = os.path.join(custom_folder, name)
                if name.startswith("__") or not os.path.isdir(folder_path):
                    continue  # skip __pycache__ and files
                image = _find_file(folder_path, IMAGE_EXTENSIONS)
                celebrations = _find_all_files(folder_path, (".mp4",))
                profiles.append(Profile(name=name, image=image, celebrations=celebrations))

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
        image = base_guest.image if base_guest else None
        celebrations = base_guest.celebrations if base_guest else []
        color = self.pick_guest_color()
        p = Profile(name=name, image=image, color=color, celebrations=celebrations)
        self.guest_profiles.append(p)
        return p
