// Contract between the profile UI (Neon) and the Rust side (Codex). Written by Claude.
// Rust implements these Tauri commands in src/crates/host/src/constella_profile.rs.
import { invoke } from "@tauri-apps/api/core";

export type Gender = "unset" | "male" | "female" | "other";

export interface Profile {
  /** Shown everywhere instead of "星衍". The stored member id stays "xingyan". */
  nickname: string;
  gender: Gender;
  /** data:image/...;base64,... of the stored 256×256 avatar, or null for the default. */
  avatarDataUrl: string | null;
  /** 总记忆: the user's big-picture background. Only the supervisor (Claude) reads it. */
  globalMemory: string;
}

export interface MemoryNote {
  id: string;
  /** ISO time */
  at: string;
  /** member id that wrote it, e.g. "claude-code", "codex" */
  by: string;
  text: string;
}

export interface GroupMemory {
  /** What the user wrote for this group. */
  text: string;
  /** Short notes the AI members saved, oldest first, at most 50. */
  notes: MemoryNote[];
}

export const PROFILE_LIMITS = {
  nickname: 20,
  globalMemory: 8000,
  groupMemory: 8000,
  noteText: 200,
  notesKept: 50,
  /** bytes of the already-resized avatar the UI sends */
  avatarBytes: 1_000_000,
} as const;

export function getProfile(): Promise<Profile> {
  return invoke("constella_profile_get");
}

export function saveProfile(nickname: string, gender: Gender): Promise<Profile> {
  return invoke("constella_profile_save", { nickname, gender });
}

/** pngBase64: a square PNG the UI already cropped and resized to 256×256 (no data: prefix). null resets to default. */
export function setAvatar(pngBase64: string | null): Promise<Profile> {
  return invoke("constella_profile_set_avatar", { pngBase64 });
}

export function saveGlobalMemory(text: string): Promise<Profile> {
  return invoke("constella_memory_save_global", { text });
}

export function getGroupMemory(groupId: string): Promise<GroupMemory> {
  return invoke("constella_group_memory_get", { groupId });
}

export function saveGroupMemory(groupId: string, text: string): Promise<GroupMemory> {
  return invoke("constella_group_memory_save", { groupId, text });
}

export function deleteGroupMemoryNote(groupId: string, id: string): Promise<GroupMemory> {
  return invoke("constella_group_memory_delete_note", { groupId, id });
}
