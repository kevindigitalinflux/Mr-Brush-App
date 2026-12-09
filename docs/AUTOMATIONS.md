# Mr Brush app automations

## Staff test notification

- Trigger. A cleaner or supervisor taps Send me a test notification in setup or Profile. This is an explicit, staff-only test.
- Delivery. The `send-test-notification` Supabase Edge Function verifies the caller's JWT and selects the active subscription owned by that caller for the requested device. The database grants one test attempt per user every 30 seconds. There is no scheduled sender.
- State. The function records acceptance or failure and removes endpoints that return 404 or 410. The service worker independently records a receipt after presenting the notification on the matching signed-in device. The Profile UI distinguishes those outcomes.
- Owner. The Mr Brush app team owns the function and SQL. Release requires a reviewed SQL trial, the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` function secrets, and the matching public key in `src/lib/pushPublicKey.ts`. Keys are provisioned at release.
