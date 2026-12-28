// Registro "tree-shaken" de ECharts: sólo se empaquetan los módulos que usamos.
import ReactEChartsCore from 'echarts-for-react/lib/core'
import * as echarts from 'echarts/core'
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  MarkAreaComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  MarkAreaComponent,
  VisualMapComponent,
  CanvasRenderer,
])

export const CHART_COLORS = {
  primary: '#FF441F',
  primarySoft: 'rgba(255, 68, 31, 0.12)',
  incident: 'rgba(220, 38, 38, 0.14)',
  incidentBorder: 'rgba(220, 38, 38, 0.55)',
  axis: '#a8a29e',
  grid: '#f0eeec',
  text: '#57534e',
}

export const BASE_TEXT = { color: CHART_COLORS.text, fontFamily: 'Inter, system-ui, sans-serif' }

export function EChart({
  option,
  height = 320,
  ariaLabel,
}: {
  option: EChartsOption
  height?: number
  ariaLabel: string
}) {
  return (
    <div role="img" aria-label={ariaLabel}>
      <ReactEChartsCore
        echarts={echarts}
        option={{ textStyle: BASE_TEXT, animationDuration: 300, ...option }}
        notMerge
        lazyUpdate
        style={{ height, width: '100%' }}
      />
    </div>
  )
}
