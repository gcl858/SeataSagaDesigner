import type { Metadata } from 'next';
import ShowcasePlayer from '@/components/showcase/ShowcasePlayer';

export const metadata: Metadata = {
  title: '專案模擬動畫導覽 · Seata Saga State Machine Designer',
  description:
    '以程式碼即時渲染 Canvas 2D 動畫，8 個專題互動章節完整介紹「專案模擬（Project Simulator）」：Feature 資料夾自動探索、Entry API 閘道與 Crash 故障注入、四維除錯時間軸、外部 Mock Server 與 SpringEL AST / Chaos 注入、21 組 E2E 斷言矩陣、L1–L3 帳本與四眼覆核、契約診斷與本機實機 Port 監聽，以及純 Java Spring Boot 3.4 多模組專案匯出。',
};

export default function ProjectSimulatorShowcasePage() {
  return <ShowcasePlayer initialTrack="project-sim" />;
}
