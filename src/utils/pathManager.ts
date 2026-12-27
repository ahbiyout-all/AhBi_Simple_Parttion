
import { Language } from '@/types';
import { bootstrapSystemEnv } from '@/services/systemBootstrapper';

export interface PathConfig {
  base: string;
  logs: string;
  backups: string;
  registry: string;
  wifi: string;
  temp: string;
  storage: string;
}

export class PathManager {
  private static config: PathConfig | null = null;
  private static isWinPE: boolean = false;
  private static targetOSDrive: string = 'C:';

  static async initialize() {
    const data = await bootstrapSystemEnv();
    
    this.isWinPE = data.isWinPE;
    this.targetOSDrive = data.targetDrive;

    const base = data.basePath;
    this.config = {
      base,
      logs: `${base}\\Logs`,
      backups: `${base}\\Backups`,
      registry: `${base}\\Backups\\Registry`,
      wifi: `${base}\\Backups\\WiFi`,
      temp: `${base}\\Temp`,
      storage: `${base}\\Storage`
    };
  }

  static getConfig(): PathConfig {
    if (!this.config) {
      // Fallback if not initialized
      return {
        base: 'C:\\AhBi_Simple_Parttion',
        logs: 'C:\\AhBi_Simple_Parttion\\Logs',
        backups: 'C:\\AhBi_Simple_Parttion\\Backups',
        registry: 'C:\\AhBi_Simple_Parttion\\Backups\\Registry',
        wifi: 'C:\\AhBi_Simple_Parttion\\Backups\\WiFi',
        temp: 'C:\\AhBi_Simple_Parttion\\Temp',
        storage: 'C:\\AhBi_Simple_Parttion\\Storage'
      };
    }
    return this.config;
  }

  static getIsWinPE() {
    return this.isWinPE;
  }

  static getTargetOSDrive() {
    return this.targetOSDrive;
  }

  static getLocalizedPathDesc(lang: Language): string {
    const path = this.getConfig().base;
    return lang === 'KO' 
      ? `데이터 저장 위치: ${path}` 
      : `Data storage location: ${path}`;
  }
}
