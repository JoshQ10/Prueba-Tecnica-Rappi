import type { EChartsOption } from 'echarts'
import type { ChatChart } from '../../types/api'
import { formatCompact, formatDateTime, formatNumber } from '../../lib/format'
import { CHART_COLORS, EChart } from './EChart'

/** Las etiquetas del eje X pueden venir como fecha ISO, fecha YYYY-MM-DD o texto libre. */
function xLabel(x: string): string {
  if (/^\d{4}-\d{2}-\d{2}T/.test(x)) return formatDateTime(x, 'dd MMM HH:mm')
  if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return formatDateTime(`${x}T12:00:00-05:00`, 'dd MMM')
  return x
}

export function buildMiniChartOption(chart: ChatChart): EChartsOption {
  return {
    grid: { left: 4, right: 8, top: 8, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (v) => formatNumber(Number(v)),
    },
    xAxis: {
      type: 'category',
      data: chart.points.map((p) => xLabel(p.x)),
      axisLabel: { fontSize: 10, hideOverlap: true },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      axisLabel: { fontSize: 10, formatter: (v: number) => formatCompact(v) },
      splitLine: { lineStyle: { color: CHART_COLORS.grid } },
    },
    series: [
      {
        type: chart.type,
        data: chart.points.map((p) => p.y),
        showSymbol: chart.points.length < 30,
        itemStyle: { color: CHART_COLORS.primary, borderRadius: chart.type === 'bar' ? [3, 3, 0, 0] : undefined },
        lineStyle: { color: CHART_COLORS.primary },
        barMaxWidth: 24,
      },
    ],
  }
}

export function MiniChart({ chart }: { chart: ChatChart }) {
  return (
    <figure className="mt-2 rounded-lg border border-stone-200 bg-white p-2">
      <figcaption className="mb-1 text-xs font-medium text-stone-600">{chart.title}</figcaption>
      <EChart option={buildMiniChartOption(chart)} height={150} ariaLabel={chart.title} />
    </figure>
  )
}
