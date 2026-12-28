import type { EChartsOption } from 'echarts'
import type { HourlyCell } from '../../types/api'
import { formatCompact, formatDay, formatNumber } from '../../lib/format'
import { CHART_COLORS, EChart } from './EChart'

const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}h`)

export function buildHeatmapOption(cells: HourlyCell[]): EChartsOption {
  const dates = [...new Set(cells.map((c) => c.date))].sort()
  const dateIndex = new Map(dates.map((d, i) => [d, i]))
  const values = cells.map((c) => c.avg)
  const max = values.length ? Math.max(...values) : 1

  return {
    grid: { left: 8, right: 8, top: 8, bottom: 48, containLabel: true },
    tooltip: {
      formatter: (p) => {
        const [h, d, v] = (p as unknown as { value: [number, number, number] }).value
        return `<div style="font-size:12px">${formatDay(dates[d])} · ${HOURS[h]}<br/><b>${formatNumber(v)}</b> tiendas visibles (prom.)</div>`
      },
    },
    xAxis: { type: 'category', data: HOURS, splitArea: { show: false }, axisTick: { show: false } },
    yAxis: {
      type: 'category',
      data: dates.map(formatDay),
      inverse: true,
      axisTick: { show: false },
    },
    visualMap: {
      min: 0,
      max,
      calculable: true,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemHeight: 160,
      itemWidth: 10,
      formatter: (v) => formatCompact(Number(v)),
      inRange: { color: ['#fff3f0', '#ffbfae', '#ff7a5c', CHART_COLORS.primary, '#a3270c'] },
    },
    series: [
      {
        type: 'heatmap',
        data: cells.map((c) => [c.hour, dateIndex.get(c.date)!, c.avg]),
        itemStyle: { borderColor: '#fff', borderWidth: 1, borderRadius: 2 },
        emphasis: { itemStyle: { borderColor: '#1d1d1f', borderWidth: 1 } },
      },
    ],
  }
}

export function HourlyHeatmap({ cells }: { cells: HourlyCell[] }) {
  const days = new Set(cells.map((c) => c.date)).size
  return (
    <EChart
      option={buildHeatmapOption(cells)}
      height={Math.max(220, days * 26 + 80)}
      ariaLabel={`Mapa de calor de tiendas visibles promedio por día y hora, ${days} días`}
    />
  )
}
