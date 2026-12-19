// test-realtime.mjs
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('❌ Set dulu SUPABASE_URL & SUPABASE_ANON_KEY di environment.')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

const TIMEOUT_MS = 10000
let passed = false

const channel = supabase.channel('solit-realtime-test', {
  config: { broadcast: { self: true } },
})

const timer = setTimeout(() => {
  if (!passed) {
    console.error(`❌ GAGAL: nggak ada pesan masuk dalam ${TIMEOUT_MS / 1000}s.`)
    console.error('   Kemungkinan WebSocket ketahan Cloudflare Tunnel, atau container realtime mati.')
    cleanup(1)
  }
}, TIMEOUT_MS)

channel
  .on('broadcast', { event: 'ping' }, (msg) => {
    passed = true
    clearTimeout(timer)
    console.log('✅ LULUS: pesan realtime diterima →', msg.payload)
    cleanup(0)
  })
  .subscribe((status) => {
    console.log('ℹ️  status:', status)
    if (status === 'SUBSCRIBED') {
      console.log('→ Terhubung, kirim pesan uji...')
      channel.send({ type: 'broadcast', event: 'ping', payload: { ts: Date.now() } })
    }
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      console.error('❌ GAGAL konek channel:', status)
      clearTimeout(timer)
      cleanup(1)
    }
  })

async function cleanup(code) {
  await supabase.removeChannel(channel)
  process.exit(code)
}