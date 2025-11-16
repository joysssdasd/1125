import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Sparkles, ArrowRight, Check, X, Shield, Coins } from 'lucide-react'

interface AIBatchPublishProps {
  userId: string
  mode?: 'admin' | 'user'
  availablePoints?: number
  defaultWechat?: string
  onComplete?: () => void
  onViewPublished?: () => void
  onUserUpdate?: (user: any) => void
}

const COST_PER_POST = 10
const MAX_USER_BATCH = 50
const MAX_ADMIN_BATCH = 500

export default function AIBatchPublish({
  userId,
  mode = 'user',
  availablePoints = 0,
  defaultWechat = '',
  onComplete,
  onViewPublished,
  onUserUpdate
}: AIBatchPublishProps) {
  const [step, setStep] = useState(1)
  const [tradeType, setTradeType] = useState<number>(2)
  const [wechatId, setWechatId] = useState(defaultWechat)
  const [textInput, setTextInput] = useState('')
  const [drafts, setDrafts] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [publishResult, setPublishResult] = useState<any>(null)
  const [parserSummary, setParserSummary] = useState<any>(null)
  const [serverMessage, setServerMessage] = useState<string | null>(null)

  useEffect(() => {
    setWechatId(defaultWechat)
  }, [defaultWechat])

  const maxDrafts = mode === 'admin' ? MAX_ADMIN_BATCH : MAX_USER_BATCH
  const estimatedCost = useMemo(
    () => (mode === 'admin' ? 0 : drafts.length * COST_PER_POST),
    [drafts.length, mode]
  )
  const canPublish =
    mode === 'admin' || availablePoints >= estimatedCost || drafts.length === 0

  const handleParse = async () => {
    if (!textInput.trim()) {
      alert('请输入交易描述文本')
      return
    }

    setLoading(true)
    setServerMessage(null)
    try {
      const { data, error } = await supabase.functions.invoke('ai-batch-publish-v2', {
        body: {
          user_id: userId,
          text_input: textInput,
          trade_type: tradeType,
          wechat_id: wechatId,
          step: 'parse',
          mode
        }
      })

      if (error) throw error

      if (data?.data?.drafts) {
        setDrafts(data.data.drafts)
        setParserSummary(data.data.summary)
        if (data.data.summary?.notice) {
          setServerMessage(data.data.summary.notice)
        }
        setStep(2)
      } else {
        alert('未能解析出有效信息，请检查文本格式')
      }
    } catch (error: any) {
      alert(error.message || 'AI解析失败')
    } finally {
      setLoading(false)
    }
  }

  const handleEditDraft = (index: number, field: string, value: any) => {
    const newDrafts = [...drafts]
    newDrafts[index][field] = value
    setDrafts(newDrafts)
  }

  const handleRemoveDraft = (index: number) => {
    setDrafts(drafts.filter((_, i) => i !== index))
  }

  const handlePublish = async () => {
    if (drafts.length === 0) {
      alert('没有可发布的草稿')
      return
    }

    if (!canPublish) {
      alert('积分不足，无法发布')
      return
    }

    if (!window.confirm(`确定要发布 ${drafts.length} 条信息吗？`)) {
      return
    }

    setLoading(true)
    try {
      const { data, error } = await supabase.functions.invoke('ai-batch-publish-v2', {
        body: {
          user_id: userId,
          drafts,
          step: 'publish',
          mode
        }
      })

      if (error) throw error

      setPublishResult(data?.data)
      if (data?.data?.updated_user && onUserUpdate) {
        onUserUpdate(data.data.updated_user)
      }
      if (data?.data?.message) {
        setServerMessage(data.data.message)
      }
      setStep(3)
      if (onComplete) onComplete()
    } catch (error: any) {
      alert(error.message || '发布失败')
    } finally {
      setLoading(false)
    }
  }

  const handleReset = () => {
    setStep(1)
    setTextInput('')
    setDrafts([])
    setPublishResult(null)
    setParserSummary(null)
  }

  const handleViewPublished = () => {
    if (onViewPublished) onViewPublished()
  }

  const renderInfoCard = () => (
    <div className="mb-6 grid gap-3 rounded-2xl border border-purple-100 bg-purple-50 p-4 text-purple-800 md:grid-cols-3">
      <div>
        <p className="text-xs uppercase tracking-wide text-purple-500">工作模式</p>
        <p className="mt-1 flex items-center gap-1 text-base font-semibold">
          <Shield className="h-4 w-4" />
          {mode === 'admin' ? '管理员（免扣积分）' : '普通用户（按条扣费）'}
        </p>
      </div>
      <div>
        <p className="text-xs uppercase tracking-wide text-purple-500">单次最多解析</p>
        <p className="mt-1 text-base font-semibold">{maxDrafts} 条</p>
      </div>
      <div>
        <p className="text-xs uppercase tracking-wide text-purple-500">积分策略</p>
        <p className="mt-1 flex items-center gap-1 text-base font-semibold">
          <Coins className="h-4 w-4" />
          {mode === 'admin' ? '无需扣费' : `约 ${COST_PER_POST} 积分 / 条`}
        </p>
      </div>
    </div>
  )

  const renderCostHint = () => (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-gray-200 bg-gray-50 p-3 text-sm text-gray-600 md:flex-row md:items-center md:justify-between">
      <div>
        预计积分消耗：<span className="font-semibold text-gray-900">{estimatedCost}</span>
      </div>
      <div>
        当前积分：<span className="font-semibold text-blue-600">{availablePoints}</span>
        {!canPublish && (
          <span className="ml-2 text-red-500">积分不足，无法发布全部草稿</span>
        )}
      </div>
    </div>
  )

  return (
    <div className="rounded-lg bg-white p-6">
      {renderInfoCard()}

      {serverMessage && (
        <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
          {serverMessage}
        </div>
      )}

      <div className="mb-6">
        <div className="mb-4 flex items-center justify-center">
          {[1, 2, 3].map((value) => (
            <div key={value} className="flex items-center">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full ${
                  step >= value ? 'bg-purple-600 text-white' : 'bg-gray-200 text-gray-500'
                }`}
              >
                {step > value ? <Check className="h-4 w-4" /> : value}
              </div>
              {value !== 3 && (
                <div
                  className={`mx-2 h-1 w-12 rounded-full ${
                    step > value ? 'bg-purple-600' : 'bg-gray-200'
                  }`}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700">交易类型</label>
            <div className="grid grid-cols-2 gap-3">
              {[{ value: 1, label: '买入' }, { value: 2, label: '卖出' }].map((item) => (
                <button
                  key={item.value}
                  onClick={() => setTradeType(item.value)}
                  className={`rounded-xl border-2 py-3 text-sm font-medium transition ${
                    tradeType === item.value
                      ? 'border-purple-600 bg-purple-50 text-purple-700'
                      : 'border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700">
              微信号（可选，默认使用账号设置）
            </label>
            <input
              value={wechatId}
              onChange={(e) => setWechatId(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-200"
              placeholder="留空则使用账号默认微信号"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700">
              交易描述文本
            </label>
            <textarea
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              rows={8}
              className="w-full rounded-2xl border border-gray-300 px-4 py-3 text-sm focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-200"
              placeholder="示例：上海梁静茹 11.15 799-1100 / 1050-1199 ..."
            />
            <p className="mt-2 text-xs text-gray-500">
              支持一次粘贴多条信息，AI 将自动拆分标题、价格、关键词等字段
            </p>
          </div>

          <button
            onClick={handleParse}
            disabled={loading || !textInput.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-purple-600 py-3 text-white shadow-lg shadow-purple-200 transition hover:bg-purple-700 disabled:opacity-50"
          >
            {loading ? '解析中...' : (
              <>
                <Sparkles className="h-5 w-5" />
                AI 解析并生成草稿
                <ArrowRight className="h-5 w-5" />
              </>
            )}
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-gray-900">AI 草稿（{drafts.length}）</h3>
            <button
              onClick={() => setStep(1)}
              className="text-sm text-gray-600 hover:text-gray-800"
            >
              返回上一页
            </button>
          </div>

          {parserSummary && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-600">
              已解析 {parserSummary.parsed} 条，可发布上限 {parserSummary.max_allowed} 条。
              请核对标题/价格后再提交。
            </div>
          )}

          {mode === 'user' && renderCostHint()}

          <div className="max-h-96 space-y-3 overflow-y-auto">
            {drafts.map((draft, index) => (
              <div key={index} className="rounded-lg border border-gray-200 p-4">
                <div className="mb-3 flex items-start justify-between">
                  <span className="text-sm font-medium text-gray-600">草稿 {index + 1}</span>
                  <button
                    onClick={() => handleRemoveDraft(index)}
                    className="text-red-500 hover:text-red-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  <div>
                    <label className="text-xs text-gray-500">标题</label>
                    <input
                      value={draft.title}
                      onChange={(e) => handleEditDraft(index, 'title', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-gray-500">价格</label>
                      <input
                        type="number"
                        value={draft.price}
                        onChange={(e) =>
                          handleEditDraft(index, 'price', parseFloat(e.target.value))
                        }
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-500">类型</label>
                      <select
                        value={draft.trade_type}
                        onChange={(e) =>
                          handleEditDraft(index, 'trade_type', parseInt(e.target.value))
                        }
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
                      >
                        <option value={1}>买入</option>
                        <option value={2}>卖出</option>
                        <option value={3}>做多</option>
                        <option value={4}>做空</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500">描述</label>
                    <textarea
                      value={draft.description || ''}
                      onChange={(e) => handleEditDraft(index, 'description', e.target.value)}
                      rows={2}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={handlePublish}
            disabled={loading || drafts.length === 0 || !canPublish}
            className="w-full rounded-2xl bg-purple-600 py-3 text-white font-medium shadow-lg shadow-purple-200 hover:bg-purple-700 disabled:opacity-50"
          >
            {loading ? '发布中...' : `批量发布（${drafts.length} 条）`}
          </button>
        </div>
      )}

      {step === 3 && publishResult && (
        <div className="space-y-5 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <Check className="h-8 w-8 text-green-600" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900">发布完成</h3>
          <div className="rounded-xl bg-gray-50 p-4">
            <p className="text-3xl font-bold text-purple-600">
              {publishResult.success_count} / {publishResult.total_count}
            </p>
            <p className="mt-1 text-sm text-gray-600">
              成功发布 {publishResult.success_count} 条，失败{' '}
              {publishResult.total_count - publishResult.success_count} 条
            </p>
            {publishResult.points_deducted > 0 && (
              <p className="mt-2 text-sm text-gray-600">
                扣除积分：<span className="font-semibold text-red-500">{publishResult.points_deducted}</span>
              </p>
            )}
          </div>

          {publishResult.errors && (
            <div className="rounded-xl bg-red-50 p-4 text-left">
              <p className="mb-2 text-sm font-medium text-red-700">失败列表</p>
              <ul className="text-sm text-red-600">
                {publishResult.errors.map((err: any, idx: number) => (
                  <li key={idx}>· {err.index || err.title || '条目'}: {err.error}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-3 md:flex-row">
            <button
              onClick={handleReset}
              className="flex-1 rounded-lg bg-gray-200 py-3 text-gray-700 hover:bg-gray-300"
            >
              继续批量发布
            </button>
            <button
              onClick={handleViewPublished}
              className="flex-1 rounded-lg bg-purple-600 py-3 text-white hover:bg-purple-700"
            >
              查看发布信息
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
