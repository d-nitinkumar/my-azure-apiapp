import type { Event } from "../events/event.model";

export type Profile = {
  id: string;
  name: string;
  role: string;
  location: string;
  bio: string;
  interests: string[];
  graduationYear: number | null;
  avatarUrl: string | null;
  completion: number;
  context?: string;
};

export type DirectoryMember = {
  id: string;
  name: string;
  role: string;
  location: string;
  bio: string;
  graduationYear: number;
  avatarUrl: string | null;
  verified: boolean;
  latitude: number | null;
  longitude: number | null;
  distance: number | null;
  focus?: string[];
};

export type CommunityEvent = Event;

