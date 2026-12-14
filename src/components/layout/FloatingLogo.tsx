import Link from 'next/link';
import { BrandMark } from '@/components/layout/BrandMark';
import { BrandTitle } from '@/components/layout/BrandTitle';
import { DEFAULT_BRAND_CONFIG } from '@/lib/brand-constants';
import type { BrandConfig } from '@/types';

interface FloatingLogoProps {
  brand?: BrandConfig;
  /** 页面有整体最大宽度框架时，相对框架绝对定位而非视口固定。 */
  withinFrame?: boolean;
}

/**
 * 左上角站点标题锁字
 *
 * - 默认 position: fixed，脱离居中容器；withinFrame 时相对页面框架定位
 * - 字标主导：NavDeck 使用 KWGTDot47 点阵标题，BrandMark 作为前置锚点
 * - 标题最后一个 ASCII 字符与 Logo 终点像素同色，形成单点强调
 * - 不使用胶囊/边框/底色，避免与右上角 FloatingToolbar 控件混淆
 * - drop-shadow 仅用于壁纸上可读性，不形成可见容器
 * - 小屏有 Logo 时收起文字，长标题截断以给右侧操作预留空间
 */
export function FloatingLogo({
  brand = DEFAULT_BRAND_CONFIG,
  withinFrame = false,
}: FloatingLogoProps) {
  // Logo 与标题都隐藏时整个区域不渲染
  if (!brand.showLogo && !brand.showTitle) return null;

  return (
    <Link
      href="/"
      title={brand.title}
      aria-label={brand.title}
      className={`${withinFrame ? 'absolute' : 'fixed'} left-4 top-6 md:left-8 z-chrome max-w-[180px] md:max-w-1/3 py-0.5 text-primary opacity-95 drop-shadow-sm transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-accent`}
    >
      {/* 品牌名即页面 h1：读屏标题导航从品牌开始，修复大纲缺级 */}
      <h1 className="flex items-center gap-1.5">
        {brand.showLogo && (
          <BrandMark size="lg" logo={brand.logo} aria-label={brand.title} />
        )}
        {brand.showTitle && (
          <BrandTitle
            title={brand.title}
            className={`brand-title brand-title-floating min-w-0 select-none truncate ${brand.showLogo ? 'hidden sm:inline' : ''}`}
          />
        )}
      </h1>
    </Link>
  );
}
