export interface AgentConfig {
  projectName: string;
  documentation: {
    primary: string;
    secondary: string;
    additional: string[];
    enforceSection: number;
  };
  sectionMapping: Record<string, {
    sections: number[];
    description: string;
  }>;
}

export interface ValidationResult {
  pass: boolean;
  checks: ValidationCheck[];
  summary: string;
}

export interface ValidationCheck {
  name: string;
  pass: boolean;
  message: string;
  detail?: string;
}

export interface DocStatus {
  file: string;
  exists: boolean;
  hasSection: boolean;
  sectionHeader?: string;
  lastUpdated?: string;
  isToday: boolean;
  error?: string;
}

export interface InitOptions {
  projectPath: string;
  primary?: string;
  secondary?: string;
  projectName?: string;
}

export interface UpdateEntryOptions {
  projectPath: string;
  entry: string;
  date?: string;
  doc?: 'primary' | 'secondary' | 'all';
}

export interface ConfigUpdateOptions {
  additional?: {
    add?: string[];
    remove?: string[];
  };
  sectionMapping?: Record<string, {
    sections: number[];
    description: string;
  }>;
  enforceSection?: number;
}

export interface MutationOutcome {
  file: string;
  status: 'updated' | 'unchanged' | 'failed';
  message: string;
}
