export type ControlEnv = {
  CONTROL_DB: D1Database;
  /** thunder | easyslip | mock */
  SLIP_PROVIDER?: string;
  THUNDER_API_KEY?: string;
  EASYSLIP_API_KEY?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  ADMIN_API_TOKEN?: string;
};
