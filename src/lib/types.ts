// Minimal subset of the Home Assistant frontend objects used by the cards.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
}

export interface EntityRegistryDisplayEntry {
  entity_id: string;
  device_id?: string;
  area_id?: string;
  labels?: string[];
  hidden?: boolean;
  entity_category?: string;
}

export interface DeviceRegistryEntry {
  id: string;
  area_id?: string | null;
}

export interface AreaRegistryEntry {
  area_id: string;
  name: string;
  floor_id?: string | null;
  icon?: string | null;
}

export interface FloorRegistryEntry {
  floor_id: string;
  name: string;
  level?: number | null;
  icon?: string | null;
}

export interface HassConnection {
  subscribeMessage<T>(callback: (msg: T) => void, msg: Record<string, any>): Promise<() => Promise<void>>;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities: Record<string, EntityRegistryDisplayEntry>;
  devices: Record<string, DeviceRegistryEntry>;
  areas: Record<string, AreaRegistryEntry>;
  floors?: Record<string, FloorRegistryEntry>;
  connection: HassConnection;
  language: string;
  /** changes when the theme / dark mode changes */
  themes?: unknown;
  locale?: { language: string };
  user?: { id: string; name: string; is_admin: boolean };
  callService(domain: string, service: string, data?: Record<string, any>): Promise<unknown>;
  formatEntityState?(stateObj: HassEntity, state?: string): string;
  formatEntityName?(stateObj: HassEntity, parts: { type: string }[], options?: { separator?: string }): string;
}

export interface ActionConfig {
  action: string;
  navigation_path?: string;
  perform_action?: string;
  target?: Record<string, any>;
  data?: Record<string, any>;
  entity?: string;
  url_path?: string;
  confirmation?: boolean | { text?: string };
  [key: string]: any;
}

export interface Actionable {
  entity?: string;
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
  double_tap_action?: ActionConfig;
}
