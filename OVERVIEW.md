# Quick Ads

A paid advertising platform for Nigerian small businesses. Advertisers create an
advertisement with an image and description, choose a one-off campaign package
and pay through Paystack. Quick Ads then sends a short personal introduction by
text message through telecom services, linking recipients to the advertisement's
public landing page at `/a/<advertisement-id>`.

**Audience:** small businesses and sellers in Nigeria.

**Current stage:** Next.js App Router application backed by Turso, Cloudflare R2
for advertisement images and Resend for email. Distribution uses a
database-backed queue with controlled batches, provider delivery reports,
pause/resume/delete management and a compensation ledger for customers whose
paid campaigns were affected by the earlier platform disruption.

**Surfaces:** homepage, register, login, public advertisement landing pages, and
a signed-in area with a bottom nav (Home, Explore, Create, My Ads, Profile) and a
side menu (Analytics, Reviews, Announcements, Wallet, Notifications, Settings,
Help, and owner-only Contacts).

The retired WhatsApp bot architecture is no longer part of the product. WhatsApp
remains only as an advertiser contact action on the public advertisement page.
