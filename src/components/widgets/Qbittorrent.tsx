import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { QB_RECONFIGURE_OPEN_EVENT } from '@/components/widgets/widget-events';
import type { QbittorrentStats, WidgetSize } from '@/types';

interface QbittorrentProps {
  stats: QbittorrentStats;
  /** 尺寸档位：S=紧凑 / M=标准 / L=详细 */
  size?: WidgetSize;
  /** 编辑态：编辑态下只拖拽不触发弹窗与 hover */
  inEditMode?: boolean;
  /** 重新配置弹窗回调 */
  onReconfigure?: () => void;
}

/** bytes/s → 大数字与单位拆分（<1MB/s 用 KB/s） */
function formatSpeedParts(bytesPerSec: number): {
  value: string;
  unit: string;
} {
  if (bytesPerSec >= 1024 * 1024) {
    return { value: (bytesPerSec / 1024 ** 2).toFixed(1), unit: 'MB/s' };
  }
  if (bytesPerSec >= 1024) {
    return { value: String(Math.round(bytesPerSec / 1024)), unit: 'KB/s' };
  }
  return { value: '0', unit: 'KB/s' };
}

/** bytes → { value, unit }（面向累计量，最高 TB） */
function formatDataParts(bytes: number): {
  value: string;
  unit: string;
} {
  if (bytes >= 1024 ** 4) {
    return { value: (bytes / 1024 ** 4).toFixed(2), unit: 'TB' };
  }
  if (bytes >= 1024 ** 3) {
    return { value: String(Math.round(bytes / 1024 ** 3)), unit: 'GB' };
  }
  if (bytes >= 1024 ** 2) {
    return { value: String(Math.round(bytes / 1024 ** 2)), unit: 'MB' };
  }
  return { value: String(Math.round(bytes / 1024)), unit: 'KB' };
}

/**
 * qBittorrent widget（Nothing / KWGT 点阵风格）
 *
 * 信息层级自上而下：身份与任务构成 → 实时速度 → 累计与剩余。
 * - S：下载速度速览
 * - M：双英雄速度（2.6rem 级）+ 任务构成头部
 * - L：M + 单行累计与剩余上下文
 */
export function Qbittorrent({
  stats,
  size = 'M',
  inEditMode = false,
  onReconfigure,
}: QbittorrentProps) {
  const { available, error, summary, lifetime, freeSpace } = stats;
  const padding = 4;
  const gap = size === 'S' ? 1.5 : 3;
  const down = formatSpeedParts(summary.downloadSpeed);
  const up = formatSpeedParts(summary.uploadSpeed);
  const dlLifetime = formatDataParts(lifetime.downloaded);
  const upLifetime = formatDataParts(lifetime.uploaded);
  const free = freeSpace != null ? formatDataParts(freeSpace) : null;
  const ratio =
    lifetime.downloaded > 0
      ? (lifetime.uploaded / lifetime.downloaded).toFixed(2)
      : '—';

  const handleCardClick = () => {
    if (inEditMode) return;
    if (onReconfigure) {
      onReconfigure();
    } else {
      window.dispatchEvent(new CustomEvent(QB_RECONFIGURE_OPEN_EVENT));
    }
  };

  const cardClass = `widget-surface transition-colors ${
    inEditMode
      ? ''
      : 'cursor-pointer select-none hover:border-amber-500/35 active:opacity-95'
  }`;

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="widget-kicker">qBittorrent</span>
      {available && size !== 'S' && (
        <span className="nas-widget-legend nas-widget-legend-wrap">
          做种 {summary.seeding} · 下载中 {summary.downloading} · 暂停{' '}
          {summary.paused}
        </span>
      )}
    </div>
  );

  const renderContent = () => {
    if (!available) {
      return (
        <VStack gap={gap} className="h-full justify-between">
          <span className="widget-kicker">qBittorrent</span>
          <Text size="sm" color="secondary">
            {error ?? 'qBittorrent 不可用'}
          </Text>
        </VStack>
      );
    }

    // S 档：字标 + 下载速度大数字
    if (size === 'S') {
      return (
        <VStack gap={2} className="h-full justify-between">
          {header}
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <ArrowDown
              size={16}
              className="self-center text-accent shrink-0"
              aria-hidden
            />
            <span className="nas-widget-value" style={{ fontSize: '1.9rem' }}>
              {down.value}
            </span>
            <span className="nas-widget-hero-total shrink-0">{down.unit}</span>
          </div>
        </VStack>
      );
    }

    // L 档：对称双英雄（与 NAS 卡英雄同量级）+ 归组累计
    if (size === 'L') {
      return (
        <VStack gap={gap} className="h-full justify-between">
          {header}
          <div className="grid grid-cols-2 gap-x-4">
            <DirectionColumn
              direction="down"
              speed={down}
              lifetime={dlLifetime}
              large
            />
            <DirectionColumn
              direction="up"
              speed={up}
              lifetime={upLifetime}
              large
            />
          </div>
          <span className="nas-widget-legend nas-widget-legend-wrap">
            剩余空间 {free ? `${free.value} ${free.unit}` : '—'} · 分享率{' '}
            {ratio}
          </span>
        </VStack>
      );
    }

    // M 档：速度与累计按方向归组，避免数值脱离上下文
    return (
      <VStack gap={gap} className="h-full justify-between">
        {header}
        <div className="grid grid-cols-2 gap-x-2">
          <DirectionColumn direction="down" speed={down} lifetime={null} />
          <DirectionColumn direction="up" speed={up} lifetime={null} />
        </div>
        <span className="nas-widget-legend nas-widget-legend-wrap">
          剩余空间 {free ? `${free.value} ${free.unit}` : '—'} · 分享率 {ratio}
        </span>
      </VStack>
    );
  };

  return (
    <Card
      className={cardClass}
      elevation="none"
      padding={padding}
      onClick={handleCardClick}
    >
      {renderContent()}
    </Card>
  );
}

/** 方向列：速度与累计归组（累计仅 L 档），空间不足时单位换行 */
function DirectionColumn({
  direction,
  speed,
  lifetime,
  large,
}: {
  direction: 'down' | 'up';
  speed: { value: string; unit: string };
  lifetime: { value: string; unit: string } | null;
  large?: boolean;
}) {
  const Icon = direction === 'down' ? ArrowDown : ArrowUp;
  return (
    <VStack gap={1} className="min-w-0">
      <HStack wrap="wrap" className="items-baseline gap-x-1 whitespace-nowrap">
        <Icon
          size={large ? 16 : 14}
          className={`self-center shrink-0 ${
            direction === 'down' ? 'text-accent' : 'text-success'
          }`}
          aria-hidden
        />
        <span
          className="nas-widget-value"
          style={{ fontSize: large ? '2.6rem' : '1.85rem' }}
        >
          {speed.value}
        </span>
        <span
          className="nas-widget-hero-total shrink-0"
          style={{ fontSize: large ? '1rem' : '0.85rem' }}
        >
          {speed.unit}
        </span>
      </HStack>
      {lifetime && (
        <span className="nas-widget-legend">
          累计 {lifetime.value} {lifetime.unit}
        </span>
      )}
    </VStack>
  );
}
