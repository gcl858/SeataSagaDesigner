import type { Metadata } from 'next';
import DocsPortal from '@/components/docs/DocsPortal';

export const metadata: Metadata = {
  title: '說明文件 · Seata Saga State Machine Designer',
  description:
    'Apache Seata Saga State Machine Designer 完整 10 章工程說明文件：視覺畫布與關聯聚焦追蹤、雙欄游標同步與拆分座標檔、YAML 註解保留、高解析 SVG/PNG 匯出、多層 SubStateMachine 鑽取、五層語意自動與 MiniMax AI 偏好排版、LIFO 補償模擬、VS Code 離線 .vsix 擴充與完整規格 FAQ。',
};

export default function DocsPage() {
  return <DocsPortal />;
}
