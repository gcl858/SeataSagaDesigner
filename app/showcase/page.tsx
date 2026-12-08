import type { Metadata } from 'next';
import ShowcasePlayer from '@/components/showcase/ShowcasePlayer';

export const metadata: Metadata = {
  title: '動畫導覽 · Seata Saga State Machine Designer',
  description:
    '以程式碼即時渲染 Canvas 2D 光流拓樸動畫，8 個互動章節完整介紹 Apache Seata Saga State Machine Designer：視覺畫布、8 類狀態節點、Spotlight 關聯聚焦、雙欄同步與 YAML 註解保留、五層語意排版、LIFO 補償模擬、專案模擬工作台與純 Java Spring Boot 多目標 IR 匯出。',
};

export default function ShowcasePage() {
  return <ShowcasePlayer />;
}
