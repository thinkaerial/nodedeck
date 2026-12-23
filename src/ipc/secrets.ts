import { invoke } from "@tauri-apps/api/core";

export interface SecretsStatus {
  encrypted: boolean;
  detail: string;
}

export const secretsStatus = (): Promise<SecretsStatus> => invoke("secrets_status");
