import type { EChartsOption } from 'echarts'
import type { Incident, Timeseries } from '../../types/api'
import { formatCompact, formatDateTime, formatNumber } from '../../lib/format'
import { CHART_COLORS, EChart } from './EChart'

export function buildTimeseriesOption(series: Timeseries, incidents: Incident[] = []): EChartsOption {
  const data = series.points.map((p) => [new Date(p.timestamp).getTime(), p.value] as [number, number | null])
  const showDays = series.interval === '1d'

  return {
    grid: { left: 8, right: 16, top: 16, bottom: 56, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: CHART_COLORS.axis } },
      formatter: (params) => {
        const p = (Array.isArray(params) ? params[0] : params) as unknown as { value: [number, number | null] }
        const [t, v] = p.value
        const when = formatDateTime(t, showDays ? 'EEE dd MMM yyyy' : 'EEE dd MMM, HH:mm')
        return `<div style="font-size:12px">${when}<br/><b>${v === null ? 'Sin datos' : formatNumber(v)}</b> tiendas visibles</div>`
      },
    },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: CHART_COLORS.axis } },
      axisLabel: {
        hideOverlap: true,
        formatter: (v: number) => formatDateTime(v, showDays ? 'dd MMM' : 'dd MMM\nHH:mm'),
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      axisLabel: { formatter: (v: number) => formatCompact(v) },
      splitLine: { lineStyle: { color: CHART_COLORS.grid } },
    },
    dataZoom: [
      { type: 'inside', throttle: 50 },
      {
        type: 'slider',
        height: 22,
        bottom: 8,
        borderColor: 'transparent',
        fillerColor: CHART_COLORS.primarySoft,
        handleStyle: { color: CHART_COLORS.primary },
        labelFormatter: (v: number) => formatDateTime(v, 'dd MMM HH:mm'),
      },
    ],
    series: [
      {
        name: 'Tiendas visibles',
        type: 'line',
        data,
        showSymbol: false,
        connectNulls: false, // los huecos de datos se ven como cortes en la línea
        sampling: 'lttb',
        lineStyle: { width: 1.5, color: CHART_COLORS.primary },
        itemStyle: { color: CHART_COLORS.primary },
        areaStyle: { color: CHART_COLORS.primarySoft },
        markArea: incidents.length
          ? {
              silent: false,
              itemStyle: { color: CHART_COLORS.incident, borderColor: CHART_COLORS.incidentBorder, borderWidth: 1 },
              label: { show: false },
              tooltip: {
                formatter: (p: unknown) => {
                  const name = (p as { name?: string }).name ?? ''
                  return `<div style="font-size:12px">${name}</div>`
                },
              },
              data: incidents.map((i) => [
                {
                  name: `Incidente: −${i.drop_pct.toLocaleString('es-CO')} % · ${formatDateTime(i.start, 'dd MMM HH:mm')}`,
                  xAxis: new Date(i.start).getTime(),
                },
                { xAxis: new Date(i.end).getTime() },
              ]),
            }
          : undefined,
      },
    ],
  }
}

export function TimeSeriesChart({ series, incidents }: { series: Timeseries; incidents?: Incident[] }) {
  return (
    <EChart
      option={buildTimeseriesOption(series, incidents)}
      height={360}
      ariaLabel={`Serie temporal de tiendas visibles, ${series.points.length} puntos con intervalo ${series.interval}`}
    />
  )
}
