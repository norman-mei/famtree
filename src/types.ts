export type RelationshipType =
  | 'biological'
  | 'adopted'
  | 'foster'
  | 'step'
  | 'half'
  | 'in-law'
  | 'godparent';

export type PartnershipType =
  | 'married'
  | 'engaged'
  | 'relationship'
  | 'separated'
  | 'divorced'
  | 'widowed'
  | 'annulled'
  | 'other';

export type TreeLayout = 'hierarchical' | 'radial' | 'grid';
export type ConnectionStyle = 'curved' | 'straight' | 'orthogonal';
export type NodeShape = 'rounded' | 'pill' | 'soft';

export interface PartnerLink {
  personId: string;
  type: PartnershipType;
  marriageDate?: string;
  divorceDate?: string;
  notes?: string;
}

export interface LifeEvent {
  id: string;
  title: string;
  date?: string;
  type?: string;
  description?: string;
  location?: string;
  icon?: string;
  relatedPersonIds?: string[];
}

export interface Person {
  id: string;
  givenNames: string;
  middleNames?: string;
  surname: string;
  surnameAtBirth?: string;
  nickname?: string;
  title?: string;
  suffix?: string;
  gender: 'male' | 'female' | 'other' | string;
  birthDate?: string;
  birthPlace?: string;
  deathDate?: string;
  deathPlace?: string;
  causeOfDeath?: string;
  burialDate?: string;
  burialPlace?: string;
  photo?: string;
  email?: string;
  phone?: string;
  address?: string;
  profession?: string;
  company?: string;
  education?: string;
  interests?: string;
  biography?: string;
  notes?: string;
  privateInfo?: boolean;
  parents: string[];
  partners: PartnerLink[];
  children: string[];
  siblings: string[];
  tags?: string[];
  events?: LifeEvent[];
  attributes?: Record<string, string | number | boolean>;
  colorOverride?: string;
}

export interface TreeSettings {
  showPhotos: boolean;
  showBirthDates: boolean;
  showDeathDates: boolean;
  showAge: boolean;
  showRelationshipLabels: boolean;
  showNicknames: boolean;
  showOccupation: boolean;
  showContact: boolean;
  compactCards: boolean;
  enableDepthShadows: boolean;
  enableHoverGlow: boolean;
  enableAnimations: boolean;
  autoCenterSelected: boolean;
  showMiniMap: boolean;
  showGridBackdrop: boolean;
  nodeShape: NodeShape;
  connectionStyle: ConnectionStyle;
  treeLayout: TreeLayout;
  boxWidth: number;
  boxHeight: number;
  fontSize: number;
  nodeSpacing: number;
  levelSpacing: number;
  maleColor: string;
  femaleColor: string;
  otherColor: string;
  backgroundColor: string;
  textColor: string;
  connectionColor: string;
  highlightColor: string;
  accentColor: string;
}

export interface ToastMessage {
  id: number;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}
