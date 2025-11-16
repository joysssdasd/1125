import { Clock, Flame, XCircle } from 'lucide-react'

interface SearchPanelProps {
  history: string[]
  trending: string[]
  onSelect: (value: string) => void
  onClearHistory: () => void
  visible: boolean
}

export function SearchPanel({
  history,
  trending,
  onSelect,
  onClearHistory,
  visible
}: SearchPanelProps) {
  if (!visible || (history.length === 0 && trending.length === 0)) {
    return null
  }

  return (
    <div className="mt-2 rounded-2xl border border-gray-200 bg-white/95 p-4 shadow-xl shadow-blue-100/50 backdrop-blur">
      {history.length > 0 && (
        <div className="mb-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-gray-500">
            <div className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              搜索历史
            </div>
            <button
              onClick={onClearHistory}
              className="flex items-center gap-1 text-gray-400 transition hover:text-gray-600"
            >
              <XCircle className="h-3.5 w-3.5" />
              清空
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {history.map((keyword) => (
              <button
                key={keyword}
                className="rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600 transition hover:border-blue-500 hover:text-blue-600"
                onClick={() => onSelect(keyword)}
              >
                {keyword}
              </button>
            ))}
          </div>
        </div>
      )}

      {trending.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-1 text-xs font-semibold text-gray-500">
            <Flame className="h-3.5 w-3.5 text-orange-500" />
            热门关键词
          </div>
          <div className="flex flex-wrap gap-2">
            {trending.map((keyword) => (
              <button
                key={keyword}
                className="rounded-full bg-orange-50 px-3 py-1 text-xs text-orange-700 transition hover:bg-orange-100"
                onClick={() => onSelect(keyword)}
              >
                {keyword}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
