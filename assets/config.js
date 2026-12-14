/* NAF Club Kaduna — site configuration.

   apiUrl : the club's own API on Hostinger (api/index.php + MySQL). It holds staff sign-in, rooms,
            rates, bookings, orders, payments and the chat assistant. On this computer (localhost)
            the local copy of the API is used instead.

   Rollback: to go back to the old Supabase setup, remove apiUrl and restore these two lines:
     supabaseUrl: 'https://tlmzhueqntwauassyevy.supabase.co',
     supabaseAnonKey: '<publishable key from Supabase → Project Settings → API Keys>',

   With neither set, the portal runs in DEMO mode (sample data saved in each browser). */
window.NAFCLUB_CONFIG = {
  apiUrl: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/api/' : 'https://nafclubkd.com/api/',
};
