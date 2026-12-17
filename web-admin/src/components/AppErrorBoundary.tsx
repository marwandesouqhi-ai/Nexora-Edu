import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'خطأ غير متوقع',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('AppErrorBoundary caught error:', error, info);
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        dir="rtl"
        className="min-h-dvh flex items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318] text-slate-900 dark:text-[#F8FAFC]"
      >
        <div className="max-w-md w-full p-8 rounded-3xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] shadow-xl text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-600 dark:text-red-300 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h1 className="font-black text-lg text-slate-900 dark:text-white">
            حدث خطأ غير متوقع أثناء عرض اللوحة
          </h1>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            نعتذر عن هذا العطل المؤقت. يمكنك إعادة تحميل لوحة التحكم لاستكمال عملك بأمان.
          </p>
          {import.meta.env.DEV && this.state.message ? (
            <div
              dir="ltr"
              className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2836] border border-slate-200 dark:border-[#243447] text-[11px] font-mono text-slate-500 dark:text-slate-400 break-words"
            >
              {this.state.message}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full min-h-11 py-2.5 px-5 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
            <span>إعادة التحميل</span>
          </button>
        </div>
      </div>
    );
  }
}
