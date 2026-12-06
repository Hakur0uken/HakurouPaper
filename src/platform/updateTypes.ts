export type SkillClient = "codex" | "claude" | "gemini" | "opencode" | "agents" | `folder-${string}`;
export type SkillRow = {
  id: SkillClient;
  status: "absent" | "current" | "eligible" | "custom" | "blocked" | "unmanaged";
  label?: string;
  directory?: string;
  revision?: string;
  backup?: string;
  failed?: boolean;
};
export type SkillChanges = Partial<Record<SkillClient, {
  action: "enable" | "update" | "disable" | "migrate";
  revision: string;
}>>;
export type UpdateProgress = { downloaded: number; total?: number };
export type SoftwareUpdateInfo = { version: string; notes: string; date?: string; kind: "in-app" | "manual" };
export type SoftwareUpdate = SoftwareUpdateInfo & {
  download: (onProgress: (progress: UpdateProgress) => void) => Promise<void>;
  install: () => Promise<void>;
  close: () => Promise<void>;
};
export type SoftwareUpdateService = {
  appVersion: () => Promise<string>;
  manageSkills: (changes: SkillChanges, pick?: boolean) => Promise<SkillRow[]>;
  companionStatus?: () => Promise<Record<string, string>>;
  check: () => Promise<{ currentVersion: string; update: SoftwareUpdate | null }>;
  openReleasePage: () => Promise<void>;
};
