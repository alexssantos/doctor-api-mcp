import { useRef, useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { isUnauthorized, saveApiKey, verifyApiKey } from '@/lib/api'

/** Shown when the server has authentication enabled and no accepted key was sent. */
export function AccessGate({ onUnlock }: { onUnlock: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string>()
  const [isChecking, setIsChecking] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const key = inputRef.current?.value.trim() ?? ''
    const fail = (message: string) => {
      setError(message)
      inputRef.current?.focus()
    }
    if (!key) return fail('Digite a chave para continuar.')

    setIsChecking(true)
    try {
      await verifyApiKey(key)
      saveApiKey(key)
      onUnlock()
    } catch (reason) {
      fail(
        isUnauthorized(reason)
          ? 'O servidor não aceitou esta chave. Confira e tente de novo.'
          : 'Não foi possível verificar a chave. Confira se o servidor está no ar.',
      )
    } finally {
      setIsChecking(false)
    }
  }

  return (
    <Card className="mx-auto mt-8 w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
          Acesso protegido
        </CardTitle>
        <CardDescription>
          Use a chave de leitura para consultar ou a de administrador para também alterar o catálogo.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-2">
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="api-key" className="text-sm font-medium">Chave de API</label>
            <Input
              ref={inputRef}
              id="api-key"
              name="api-key"
              type="password"
              autoComplete="current-password"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'api-key-error' : 'api-key-hint'}
            />
            {error ? (
              <p id="api-key-error" className="text-xs text-destructive-fg">{error}</p>
            ) : (
              <p id="api-key-hint" className="text-xs text-muted-foreground">Ela é esquecida quando você fecha esta aba.</p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={isChecking}>
            {isChecking && <Spinner />}
            Entrar
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
