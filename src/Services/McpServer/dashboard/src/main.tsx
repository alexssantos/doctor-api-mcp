import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { isUnauthorized } from '@/lib/api'
import './index.css'
import App from './App.tsx'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Without a valid key every poll fails the same way until the person enters one.
      refetchInterval: (query) => (isUnauthorized(query.state.error) ? false : 15_000),
      refetchOnWindowFocus: false,
      retry: (failures, error) => failures < 1 && !isUnauthorized(error),
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delayDuration={150}>
          <App />
        </TooltipProvider>
        <Toaster position="bottom-right" closeButton />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
)
