export type LoginStage = "password" | "code" | "link" | "done";

export interface LoginState {
  stage: LoginStage;
  name?: string;
  error?: string;
  info?: string;
  botLink?: string;
  linkUrl?: string;
}
