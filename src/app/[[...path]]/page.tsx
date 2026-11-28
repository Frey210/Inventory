import { presentAudits } from "@/server/audit-presentation";
import { conversionFingerprint } from "@/server/conversion-fingerprint";
import { labels } from "@/components/data";
import Link from "next/link";
import Form from "next/form";
import { Suspense } from "react";
import { pageDataNeeds } from "@/server/page-data";
import { PageSkeleton } from "@/components/page-skeleton";
import { EditorFocus } from "@/components/editor-focus";
import { InstallApp } from "@/components/pwa";
import { SearchSubmit } from "@/components/navigation";
import Image from "next/image";
import { Labels } from "@/components/labels";
import { Analytics } from "@/components/analytics";
import {
  Boxes,
  Radio,
  CircuitBoard,
  Wrench,
  ArrowUpRight,
  ArrowDownToLine,
  Plus,
  Clock3,
  ClipboardCheck,
  RotateCcw,
  ChevronDown,
  Pencil,
  Hand,
  ScanLine,
  QrCode,
  BarChart3,
  MapPin,
  ArrowRight,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Archive,
  PackageCheck,
} from "lucide-react";
import {
  ItemVisual,
  SearchBox,
  EmptyState,
  LocationTag,
  SectionLink,
} from "@/components/inventory-visuals";
import { eligible } from "@/server/rules";
import { redirect, notFound } from "next/navigation";
import { db, Prisma } from "@/server/db";
import { getSettings } from "@/server/settings";
import { openingColumns } from "@/server/opening";
import { currentUser, own, permit } from "@/server/policy";
import { Shell } from "@/components/shell";
import {
  ActionForm,
  type Field,
  type Option,
  type CatalogItem,
} from "@/components/forms";
import { Login, MfaSetup } from "@/components/auth-client";
import { Scanner } from "@/components/scanner";
import { Badge, Heading, Table, DateLabel } from "@/components/data";

export const dynamic = "force-dynamic";
const names: Record<string, string> = {
  location: "Lokasi",
  type: "Jenis Barang",
  category: "Kategori",
  unit: "Satuan",
  supplier: "Supplier",
  project: "Proyek/Cost Center",
};
const serialize = <T,>(x: T) => JSON.parse(JSON.stringify(x));
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const segments = (await params).path || [];
  const path = "/" + segments.join("/");
  const query = await searchParams;
  if (
    ["/login", "/forgot-password", "/reset-password", "/verify-2fa"].includes(
      path,
    )
  )
    return (
      <main id="main" className="login-page">
        <div className="login-panel">
          <section className="login-brand">
            <div>
              <Image src="/logo.jpg" alt="Logo MTC" width={90} height={90} />
              <h2 style={{ marginTop: 24 }}>MTC Inventory</h2>
              <p>PT MEDIA TEKNOLOGI CELEBES</p>
            </div>
            <div className="login-illustration">
              <CircuitBoard size={72} strokeWidth={1} aria-hidden />
              <Wrench size={40} strokeWidth={1.2} aria-hidden />
              <Radio size={42} strokeWidth={1.2} aria-hidden />
            </div>
            <div>
              <h2>
                Barang tertata.
                <br />
                Tim siap berkarya.
              </h2>
              <p>
                Temukan komponen dan alat yang dibutuhkan untuk ide IoT
                berikutnya.
              </p>
            </div>
          </section>
          <section className="login-content">
            <h1>{path === "/login" ? "Selamat datang" : "Pemulihan akses"}</h1>
            <p className="muted">
              {path === "/login"
                ? "Masuk dengan akun internal perusahaan."
                : "Hubungi Admin Sistem untuk reset akun. Kanal email pemulihan belum dikonfigurasi; password tidak dikirim melalui chat atau email otomatis."}
            </p>
            {path === "/login" ? (
              <Login />
            ) : (
              <Link href="/login">Kembali ke Login</Link>
            )}
          </section>
        </div>
      </main>
    );
  const user = await currentUser();
  if (!user) redirect("/login");
  const tech = user.role === "TECHNICIAN";
  const base = tech ? "/me" : "/admin";
  if (/^\/loans\/[^/]+$/.test(path)) redirect(`${base}/loans/${segments[1]}`);
  if (path === "/")
    redirect(
      user.mustChangePassword ? "/profile" : tech ? "/me" : "/admin/dashboard",
    );
  if (user.mustChangePassword && path !== "/profile") redirect("/profile");
  if (tech && path.startsWith("/admin")) notFound();
  if (/^\/admin\/items\/[^/]+\/correct$/.test(path) && user.role !== "ADMIN")
    notFound();
  if (!tech && path.startsWith("/me")) redirect("/admin/dashboard");
  return (
    <Shell actor={user} path={path}>
      <Suspense key={path + JSON.stringify(query)} fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </Shell>
  );

  async function Content() {
    if (!user) return null;
    const canWrite = ["ADMIN", "WAREHOUSE"].includes(user.role);
    if (path === "/admin/imports") {
      permit(user, "users");
      const batches = await db.record.findMany({
        where: { kind: "opening_import" },
        orderBy: { createdAt: "desc" },
        take: 25,
      });
      return (
        <>
          <Heading
            title="Impor Saldo Pembukaan"
            description="Dry run memeriksa setiap baris dan membuat draft penerimaan. Saldo berubah hanya setelah draft ditinjau, direkonsiliasi dengan hitung fisik, lalu diposting."
          />
          <section className="panel">
            <p>Siapkan master/SKU dahulu. Header CSV wajib berurutan:</p>
            <code>{openingColumns.join(",")}</code>
            <p>
              Serialized: satu tag per baris, quantity 1. calibration_required:
              true/false. valid_until: tanggal ISO atau kosong. Pinjaman legacy
              memerlukan rekonsiliasi terpisah; jangan dimasukkan sebagai stok
              tersedia.
            </p>
            <ActionForm
              action="opening-import"
              label="Validasi Dry Run"
              fields={[
                { name: "batchId", label: "Batch ID unik", required: true },
                {
                  name: "reason",
                  label: "Sumber dan dasar rekonsiliasi",
                  required: true,
                },
                {
                  name: "csv",
                  label: "CSV saldo pembukaan (maksimal 100 baris)",
                  type: "textarea",
                  required: true,
                },
              ]}
            />
          </section>
          <section className="panel">
            <h2>Hasil validasi per batch</h2>
            {batches.map((b) => {
              const payload = b.payload as {
                documentId?: string;
                rows: {
                  row: number;
                  values: Record<string, string>;
                  errors: string[];
                }[];
              };
              return (
                <details key={b.id}>
                  <summary>
                    {b.referenceId} ·{" "}
                    {b.status === "validated"
                      ? "Valid, draft siap ditinjau"
                      : "Perlu koreksi"}
                  </summary>
                  {payload.documentId && (
                    <Link href={`/admin/receipts/${payload.documentId}`}>
                      Tinjau Draft & Rekonsiliasi
                    </Link>
                  )}
                  <Table
                    headers={[
                      "Baris",
                      "SKU",
                      "Lokasi",
                      "Jumlah",
                      "Tag",
                      "Hasil",
                    ]}
                    rows={payload.rows.map((r) => [
                      r.row,
                      r.values.sku,
                      r.values.location,
                      r.values.quantity,
                      r.values.tag,
                      r.errors.join("; ") || "Valid",
                    ])}
                  />
                </details>
              );
            })}
          </section>
        </>
      );
    }
    if (path === "/admin/labels") {
      permit(user, "read");
      return <Labels query={query} actorId={user.id} />;
    }
    if (path === "/admin/analytics") {
      permit(user, "read");
      return <Analytics actor={user} days={query.days} />;
    }
    const scanMissing = query.scan === "missing";
    const needs = pageDataNeeds(path);
    const [masters, rawItems] = await Promise.all([
      needs.masters
        ? db.master.findMany({ orderBy: [{ kind: "asc" }, { name: "asc" }] })
        : Promise.resolve([]),
      needs.items
        ? db.item.findMany({
            where: {
              ...(tech || needs.stock
                ? {
                    active: !(
                      user.role === "ADMIN" &&
                      path === "/admin/items" &&
                      query.archived === "1"
                    ),
                  }
                : {}),
              ...(query.q
                ? {
                    OR: [
                      { name: { contains: query.q, mode: "insensitive" } },
                      { sku: { contains: query.q, mode: "insensitive" } },
                      {
                        assets: {
                          some: {
                            OR: [
                              { tag: { equals: query.q, mode: "insensitive" } },
                              {
                                serial: {
                                  equals: query.q,
                                  mode: "insensitive",
                                },
                              },
                            ],
                          },
                        },
                      },
                    ],
                  }
                : {}),
            },
            include: {
              balances: needs.stock,
              assets: needs.stock
                ? { where: { availability: { not: "voided" } } }
                : false,
            },
            orderBy: { sku: "asc" },
            take: 1000,
          })
        : Promise.resolve([]),
    ]);
    const items = rawItems.map((i) => ({
      ...i,
      balances: i.balances ?? [],
      assets: i.assets ?? [],
    }));
    const masterById = new Map(masters.map((m) => [m.id, m]));
    const activeMasterIds = new Set(
      masters.filter((m) => m.active).map((m) => m.id),
    );
    const lookup = (id: string | null | undefined) =>
      masterById.get(id || "")?.name || id || "—";
    const options = (kind: string): Option[] =>
      serialize(
        masters
          .filter((m) => m.kind === kind && m.active)
          .map((m) => ({
            id: m.id,
            name: kind === "location" ? `${m.code} · ${m.name}` : m.name,
            details: m.details,
          })),
      );
    const select = (
      name: string,
      label: string,
      kind: string,
      required = true,
      value?: string,
    ): Field => ({
      name,
      label,
      type: "select",
      options: options(kind),
      required,
      value,
    });
    const selectableItems = items.filter(
      (i) =>
        i.active &&
        [i.typeId, i.categoryId, i.unitId].every((id) =>
          activeMasterIds.has(id),
        ),
    );
    const fractional = (itemId: string) => {
      const item = items.find((i) => i.id === itemId);
      return (
        item?.tracking === "quantity" &&
        !!(masterById.get(item.unitId)?.details as { fractional?: boolean })
          ?.fractional
      );
    };
    const scope = tech ? { actorId: user.id } : {};
    const available = (item: (typeof items)[number], locationId?: string) =>
      item.tracking === "quantity"
        ? item.balances
            .filter((b) => !locationId || b.locationId === locationId)
            .reduce(
              (n, b) => n.add(b.onHand.sub(b.reserved)),
              new Prisma.Decimal(0),
            )
        : new Prisma.Decimal(
            item.assets.filter(
              (a) =>
                eligible(a) && (!locationId || a.locationId === locationId),
            ).length,
          );
    const number = (value: Prisma.Decimal | number) =>
      new Intl.NumberFormat("id-ID", { maximumFractionDigits: 4 }).format(
        Number(value),
      );
    if (path === "/profile")
      return (
        <>
          <InstallApp />
          <Heading
            title="Profil & Keamanan"
            description="Identitas internal, password dan autentikasi dua faktor."
          />
          <section className="panel">
            <h2>{user.name}</h2>
            <p>
              {user.username} · {user.role}
            </p>
            {user.mustChangePassword && (
              <div className="alert warning">
                Ubah password awal sebelum mengakses modul aplikasi.
              </div>
            )}
            <ActionForm
              action="password"
              label="Ubah Password"
              fields={[
                {
                  name: "currentPassword",
                  label: "Password saat ini",
                  type: "password",
                  required: true,
                },
                {
                  name: "newPassword",
                  label: "Password baru (minimal 12 karakter)",
                  type: "password",
                  required: true,
                },
              ]}
            />
          </section>
          <section className="panel">
            <MfaSetup />
          </section>
        </>
      );
    if (path === "/admin/dashboard" || path === "/me") {
      const [pending, loans, inspection, overdue, recent] = await Promise.all([
        db.document.count({
          where: { kind: "request", status: "submitted", ...scope },
        }),
        db.loan.findMany({
          where: { status: "active", ...(tech ? { borrowerId: user.id } : {}) },
          include: { lines: true },
          orderBy: { dueAt: "asc" },
          take: 5,
        }),
        tech
          ? Promise.resolve(0)
          : db.asset.count({ where: { availability: "pending_inspection" } }),
        db.loan.count({
          where: {
            status: "active",
            dueAt: { lt: new Date() },
            lines: { some: { receivedAt: null } },
            ...(tech ? { borrowerId: user.id } : {}),
          },
        }),
        db.document.findMany({
          where: scope,
          orderBy: { createdAt: "desc" },
          take: 4,
        }),
      ]);
      const activeItems = items.filter((i) => i.active);
      const low = activeItems.filter((i) => available(i).lte(i.minStock));
      const categories = masters
        .filter((m) => m.kind === "category" && m.active)
        .map((m) => ({
          ...m,
          count: activeItems.filter((i) => i.categoryId === m.id).length,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
      const locations = masters.filter(
        (m) =>
          m.kind === "location" &&
          m.active &&
          !masters.some((child) => child.parentId === m.id && child.active),
      );
      return (
        <>
          <Heading
            title={`Halo, ${user.name.split(" ")[0]}!`}
            href={tech ? undefined : "/admin/analytics"}
            action="Analitik gudang"
            actionIcon={<BarChart3 size={18} aria-hidden />}
            description={
              tech
                ? "Komponen untuk ide berikutnya. Alat untuk menyelesaikannya."
                : "Semua barang dan pekerjaan gudang, dalam satu tempat."
            }
          />
          <section className="start-work">
            <div className="start-copy">
              <h2>Apa yang ingin dikerjakan?</h2>
              <p>
                Temukan komponen, cek letak barang, atau pinjam alat untuk
                proyek tim.
              </p>
              <Form action={`${base}/items`} className="home-search">
                <SearchBox placeholder="Cari ESP32, sensor, solder…" />
                <SearchSubmit aria-label="Cari barang">
                  <ArrowRight size={22} aria-hidden />
                </SearchSubmit>
              </Form>
            </div>
            <div className="quick-actions">
              <Link
                href={
                  tech
                    ? "/me/requests/new?mode=quantity"
                    : canWrite
                      ? "/admin/requests/new?mode=quantity"
                      : "/admin/items?tracking=quantity"
                }
              >
                <CircuitBoard size={27} strokeWidth={1.5} aria-hidden />
                <span>
                  <strong>
                    {tech || canWrite ? "Ambil komponen" : "Lihat komponen"}
                  </strong>
                  <small>Untuk dipakai di proyek</small>
                </span>
                <ArrowUpRight size={20} aria-hidden />
              </Link>
              <Link
                href={
                  tech
                    ? "/me/requests/new?mode=serialized"
                    : canWrite
                      ? "/admin/requests/new?mode=serialized"
                      : "/admin/items?tracking=serialized"
                }
              >
                <Wrench size={27} strokeWidth={1.5} aria-hidden />
                <span>
                  <strong>
                    {tech || canWrite ? "Pinjam alat" : "Lihat alat"}
                  </strong>
                  <small>Gunakan, lalu kembalikan</small>
                </span>
                <ArrowUpRight size={20} aria-hidden />
              </Link>
            </div>
          </section>
          <div className="stats dashboard-stats">
            <Link className="stat" href={`${base}/items`}>
              <span className="stat-label">
                <Boxes size={20} aria-hidden />
                Jenis barang
              </span>
              <strong>{activeItems.length}</strong>
              <small>Di katalog gudang</small>
            </Link>
            <Link
              className="stat"
              href={tech ? "/me/history" : "/admin/requests"}
            >
              <span className="stat-label">
                <ClipboardCheck size={20} aria-hidden />
                Permintaan
              </span>
              <strong>{pending}</strong>
              <small>Menunggu persetujuan</small>
            </Link>
            <Link className="stat" href={`${base}/loans?overdue=true`}>
              <span className="stat-label">
                <Clock3 size={20} aria-hidden />
                Lewat tenggat
              </span>
              <strong>{overdue}</strong>
              <small>Perlu dikembalikan</small>
            </Link>
            <Link className="stat" href={tech ? "/me/loans" : "/admin/returns"}>
              <span className="stat-label">
                <RotateCcw size={20} aria-hidden />
                {tech ? "Pinjaman saya" : "Perlu diperiksa"}
              </span>
              <strong>
                {tech
                  ? await db.loan.count({
                      where: { status: "active", borrowerId: user.id },
                    })
                  : inspection}
              </strong>
              <small>{tech ? "Sedang digunakan" : "Barang kembali"}</small>
            </Link>
          </div>
          <div className="dashboard-grid">
            <section className="panel catalog-overview">
              <div className="section-heading">
                <h2>Isi gudang</h2>
                <SectionLink href={`${base}/items`}>Lihat barang</SectionLink>
              </div>
              {categories.length ? (
                <div className="category-chart">
                  {categories.map((c) => (
                    <Link key={c.id} href={`${base}/items?category=${c.id}`}>
                      <ItemVisual name={c.name} />
                      <span>
                        <strong>{c.name}</strong>
                        <span className="category-track">
                          <span
                            style={{
                              width: `${Math.max(3, (c.count / Math.max(1, activeItems.length)) * 100)}%`,
                            }}
                          />
                        </span>
                      </span>
                      <b>
                        {c.count}
                        <small> jenis</small>
                      </b>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Gudang siap ditata"
                  description={
                    canWrite
                      ? "Mulai dengan lokasi rak dan kategori, lalu tambahkan barang tim."
                      : "Petugas sedang menyiapkan katalog barang. Barang akan tampil di sini setelah ditambahkan."
                  }
                  href={canWrite ? "/admin/masters" : undefined}
                  action="Siapkan gudang"
                />
              )}
            </section>
            <section className="panel">
              <div className="section-heading">
                <h2>{tech ? "Siap melanjutkan?" : "Perlu perhatian"}</h2>
                <span className="section-icon">
                  <ClipboardCheck size={20} aria-hidden />
                </span>
              </div>
              <div className="attention-list">
                <Link href={tech ? "/me/pickups" : "/admin/requests"}>
                  <span className="attention-icon">
                    <ClipboardCheck size={22} aria-hidden />
                  </span>
                  <span>
                    <strong>
                      {tech ? "Ambil barang disetujui" : "Tinjau permintaan"}
                    </strong>
                    <small>
                      {tech
                        ? "Konfirmasi penerimaan dari petugas"
                        : `${pending} permintaan menunggu`}
                    </small>
                  </span>
                  <ArrowRight size={18} aria-hidden />
                </Link>
                <Link href={tech ? "/me/loans" : "/admin/items?stock=low"}>
                  <span className="attention-icon warm">
                    <CircuitBoard size={22} aria-hidden />
                  </span>
                  <span>
                    <strong>
                      {tech ? "Kembalikan alat" : "Cek stok menipis"}
                    </strong>
                    <small>
                      {tech
                        ? "Lihat alat yang sedang digunakan"
                        : `${low.length} jenis mencapai batas minimum`}
                    </small>
                  </span>
                  <ArrowRight size={18} aria-hidden />
                </Link>
                {!tech && (
                  <Link href="/admin/receipts/new">
                    <span className="attention-icon green">
                      <ArrowDownToLine size={22} aria-hidden />
                    </span>
                    <span>
                      <strong>Catat barang masuk</strong>
                      <small>Tambahkan penerimaan baru</small>
                    </span>
                    <Plus size={18} aria-hidden />
                  </Link>
                )}
              </div>
            </section>
            <section className="panel">
              <div className="section-heading">
                <h2>{tech ? "Alat yang dipinjam" : "Peminjaman aktif"}</h2>
                <SectionLink href={`${base}/loans`}>Semua</SectionLink>
              </div>
              {loans.length ? (
                <div className="activity-list">
                  {loans.map((l) => (
                    <Link key={l.id} href={`${base}/loans/${l.id}`}>
                      <span className="activity-icon">
                        <Wrench size={21} aria-hidden />
                      </span>
                      <span>
                        <strong>{l.number}</strong>
                        <small>
                          Kembali{" "}
                          <DateLabel value={l.dueAt} dateOnly={l.dueDateOnly} />
                        </small>
                      </span>
                      <span className="count-label">
                        {l.lines.filter((x) => !x.receivedAt).length} alat
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Belum ada alat dipinjam"
                  description="Peminjaman aktif dan tanggal pengembaliannya akan tampil di sini."
                />
              )}
            </section>
            <section className="panel">
              <div className="section-heading">
                <h2>Aktivitas terbaru</h2>
                <SectionLink href={tech ? "/me/history" : "/admin/receipts"}>
                  Lihat
                </SectionLink>
              </div>
              {recent.length ? (
                <div className="activity-list">
                  {recent.map((d) => (
                    <Link
                      key={d.id}
                      href={`${base}/${tech ? "requests" : d.kind === "receipt" ? "receipts" : "requests"}/${d.id}`}
                    >
                      <span className="activity-icon">
                        <PackageCheck size={21} aria-hidden />
                      </span>
                      <span>
                        <strong>
                          {d.kind === "receipt"
                            ? "Barang masuk"
                            : "Permintaan barang"}
                        </strong>
                        <small>
                          {d.number} · <DateLabel value={d.createdAt} />
                        </small>
                      </span>
                      <Badge value={d.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Belum ada aktivitas"
                  description="Penerimaan dan permintaan barang akan tercatat di sini."
                />
              )}
            </section>
          </div>
          {!!locations.length && (
            <section className="panel location-overview">
              <div className="section-heading">
                <h2>
                  <MapPin size={20} aria-hidden />
                  Jelajahi rak & penyimpanan
                </h2>
                <SectionLink
                  href={tech ? "/me/items" : "/admin/masters?tab=location"}
                >
                  Semua lokasi
                </SectionLink>
              </div>
              <div className="rack-links">
                {locations.slice(0, 12).map((m) => (
                  <Link key={m.id} href={`${base}/items?location=${m.id}`}>
                    <MapPin size={17} aria-hidden />
                    <strong>{m.code}</strong>
                    <span>{m.name}</span>
                    <ArrowRight size={16} aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      );
    }
    if (path === "/admin/masters") {
      permit(user, "read");
      const kind = Object.keys(names).includes(query.tab || "")
        ? query.tab!
        : "location";
      const edit = query.edit
        ? masters.find((m) => m.id === query.edit && m.kind === kind)
        : null;
      if (query.edit && !edit) notFound();
      const detail = (edit?.details || {}) as Record<string, unknown>;
      const locationPath = (row: (typeof masters)[number]): string => {
        const parts = [row.name];
        const visited = new Set([row.id]);
        let parent = masters.find((m) => m.id === row.parentId);
        while (parent && !visited.has(parent.id)) {
          parts.unshift(parent.name);
          visited.add(parent.id);
          parent = masters.find((m) => m.id === parent?.parentId);
        }
        return parts.join(" / ");
      };
      const filtered = masters.filter(
        (m) =>
          m.kind === kind &&
          (!query.q ||
            `${m.code} ${locationPath(m)}`
              .toLowerCase()
              .includes(query.q.toLowerCase())) &&
          (!query.active || m.active === (query.active === "yes")) &&
          (!query.parent || m.parentId === query.parent),
      );
      const pageNumber = Math.max(
        1,
        Math.min(Math.ceil(filtered.length / 25) || 1, Number(query.page) || 1),
      );
      const masterFields: Field[] = [
        { name: "code", label: "Kode", required: true, value: edit?.code },
        { name: "name", label: "Nama", required: true, value: edit?.name },
        {
          name: "details.description",
          label: "Keterangan",
          type: "textarea",
          value: String(detail.description || ""),
        },
        {
          name: "active",
          label: "Aktif",
          type: "checkbox",
          value: edit?.active ?? true,
        },
      ];
      if (kind === "location")
        masterFields.push(
          select(
            "parentId",
            "Lokasi induk",
            "location",
            false,
            edit?.parentId || "",
          ),
          {
            name: "details.locationType",
            label: "Tipe lokasi",
            type: "select",
            value: String(detail.locationType || ""),
            options: [
              "Gudang",
              "Blok",
              "Rak",
              "Level",
              "Box",
              "Lokasi Penggunaan",
            ].map((v) => ({ id: v, name: v })),
            required: true,
          },
        );
      if (kind === "unit")
        masterFields.push({
          name: "details.fractional",
          label: "Menerima jumlah pecahan",
          type: "checkbox",
          value: !!detail.fractional,
        });
      if (kind === "category")
        masterFields.push(
          select(
            "details.defaultTypeId",
            "Default jenis",
            "type",
            false,
            String(detail.defaultTypeId || ""),
          ),
          select(
            "details.defaultUnitId",
            "Default satuan",
            "unit",
            false,
            String(detail.defaultUnitId || ""),
          ),
          select(
            "details.defaultLocationId",
            "Default lokasi",
            "location",
            false,
            String(detail.defaultLocationId || ""),
          ),
          {
            name: "details.photoId",
            label: "Foto ilustrasi kategori",
            type: "photo",
            value: String(detail.photoId || ""),
          },
        );
      return (
        <>
          <Heading
            title="Master Data"
            description="Siapkan rak, kategori, dan katalog barang tim di sini."
          />
          <div className="alert">
            Urutan setup: Lokasi · Jenis · Satuan · Kategori · Katalog & Foto ·
            Penerimaan.
          </div>
          {user.role === "ADMIN" && (
            <p>
              <Link href="/admin/imports">
                Impor saldo pembukaan dengan dry run
              </Link>
            </p>
          )}
          <nav className="tabs" aria-label="Jenis master">
            {Object.entries(names).map(([key, name]) => (
              <Link
                aria-current={kind === key ? "page" : undefined}
                key={key}
                href={`/admin/masters?tab=${key}`}
              >
                {name}
              </Link>
            ))}
            <Link href="/admin/items">Katalog & Foto</Link>
          </nav>
          <section className="panel">
            <h2>{names[kind]}</h2>
            <Form className="form-grid" action={path}>
              <input type="hidden" name="tab" value={kind} />
              <label>
                Cari kode/nama
                <input name="q" defaultValue={query.q} />
              </label>
              <label>
                Status
                <select name="active" defaultValue={query.active || ""}>
                  <option value="">Semua</option>
                  <option value="yes">Aktif</option>
                  <option value="no">Nonaktif</option>
                </select>
              </label>
              {kind === "location" && (
                <label>
                  Lokasi induk
                  <select name="parent" defaultValue={query.parent || ""}>
                    <option value="">Semua tingkatan</option>
                    {masters
                      .filter((m) => m.kind === "location")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {locationPath(m)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <button type="submit">Terapkan Filter</button>
            </Form>
            <Table
              headers={["Kode", "Nama", "Induk/Default", "Status", "Aksi"]}
              rows={filtered
                .slice((pageNumber - 1) * 25, pageNumber * 25)
                .map((m) => [
                  m.code,
                  kind === "location" ? locationPath(m) : m.name,
                  m.parentId
                    ? lookup(m.parentId)
                    : kind === "category"
                      ? ["defaultTypeId", "defaultUnitId", "defaultLocationId"]
                          .map((key) =>
                            lookup((m.details as Record<string, string>)[key]),
                          )
                          .join(" · ")
                      : "—",
                  <Badge
                    key="active"
                    value={m.active ? "active" : "cancelled"}
                  />,
                  canWrite ? (
                    <Link
                      key={m.id}
                      href={`?${new URLSearchParams({ ...Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined) as [string, string][]), tab: kind, edit: m.id })}#master-editor`}
                    >
                      Edit
                    </Link>
                  ) : (
                    "Baca saja"
                  ),
                ])}
            />
            <nav className="actions" aria-label="Halaman hasil master">
              <span>
                {filtered.length} hasil · Halaman {pageNumber}
              </span>
              {pageNumber > 1 && (
                <Link
                  href={`?${new URLSearchParams({ tab: kind, q: query.q || "", active: query.active || "", parent: query.parent || "", page: String(pageNumber - 1) })}`}
                >
                  Sebelumnya
                </Link>
              )}
              {pageNumber * 25 < filtered.length && (
                <Link
                  href={`?${new URLSearchParams({ tab: kind, q: query.q || "", active: query.active || "", parent: query.parent || "", page: String(pageNumber + 1) })}`}
                >
                  Berikutnya
                </Link>
              )}
            </nav>
          </section>
          {canWrite && (kind !== "type" || edit) && (
            <section className="panel" id="master-editor" tabIndex={-1}>
              {edit && <EditorFocus identity={edit.id} />}
              <h2>
                {edit ? "Edit" : "Tambah"} {names[kind]}
              </h2>
              {edit && (
                <Link
                  href={`?${new URLSearchParams({ tab: kind, q: query.q || "", active: query.active || "", parent: query.parent || "", page: String(pageNumber) })}`}
                >
                  Batal / kembali ke daftar
                </Link>
              )}
              <ActionForm
                key={edit?.id || kind}
                action="master"
                base={{
                  kind,
                  ...(edit ? { id: edit.id, version: edit.version } : {}),
                  ...(kind === "type" ? { details: detail } : {}),
                }}
                fields={masterFields}
              />
            </section>
          )}
          {kind === "type" && (
            <p className="muted">
              Kode dan tracking jenis sistem dijaga tetap; perubahan label/aktif
              tersedia melalui Edit.
            </p>
          )}
        </>
      );
    }
    if (
      ["/admin/items/new"].includes(path) ||
      /^\/admin\/items\/[^/]+\/edit$/.test(path)
    ) {
      permit(user, "master");
      const item =
        segments[2] !== "new"
          ? await db.item.findUnique({
              where: { id: segments[2] },
              include: { assets: true },
            })
          : null;
      const conversion =
        item &&
        user.role === "ADMIN" &&
        item.tracking === "serialized" &&
        masterById.get(item.typeId)?.code === "EQUIPMENT"
          ? {
              units: item.assets.filter((a) => a.availability !== "voided")
                .length,
              unitName: lookup(item.unitId),
              locations: [
                ...new Set(
                  item.assets
                    .filter((a) => a.availability !== "voided")
                    .map((a) => lookup(a.locationId)),
                ),
              ].join(", "),
            }
          : undefined;
      return (
        <>
          <Heading
            title={item ? "Edit Barang" : "Tambah Katalog Barang"}
            description={
              item
                ? "Perbaiki detail katalog di sini. Menghapus salah input memakai tindakan terpisah dengan alasan dan konfirmasi SKU."
                : "Pilih kategori untuk memakai default. Menyimpan katalog tidak menambah stok."
            }
            href={
              item && user.role === "ADMIN"
                ? `/admin/items/${item.id}/correct?hapus=1#hapus-input`
                : undefined
            }
            action="Hapus barang salah input"
            actionIcon={<Archive size={18} aria-hidden />}
            secondary
          />
          <section className="panel">
            <ActionForm
              key={item ? `${item.id}-${item.version}` : "new-item"}
              action="item"
              conversion={conversion}
              defaults={options("category")}
              base={
                item
                  ? serialize({
                      id: item.id,
                      version: item.version,
                      ...(conversion
                        ? {
                            expectedConversion: conversionFingerprint(
                              item.assets,
                            ),
                          }
                        : {}),
                    })
                  : {}
              }
              fields={[
                {
                  name: "sku",
                  label: "Kode SKU",
                  required: true,
                  value: item?.sku,
                },
                {
                  name: "name",
                  label: "Nama barang",
                  required: true,
                  value: item?.name,
                },
                select(
                  "categoryId",
                  "Kategori",
                  "category",
                  true,
                  item?.categoryId,
                ),
                select("typeId", "Jenis barang", "type", true, item?.typeId),
                select("unitId", "Satuan dasar", "unit", true, item?.unitId),
                select(
                  "locationId",
                  "Lokasi default",
                  "location",
                  true,
                  item?.locationId,
                ),
                {
                  name: "minStock",
                  label: "Minimum stok",
                  type: "number",
                  value: item?.minStock.toString() || "0",
                  required: true,
                },
                {
                  name: "photoId",
                  label: "Foto utama",
                  type: "photo",
                  value: item?.photoId || "",
                },
                {
                  name: "description",
                  label: "Spesifikasi/kelengkapan",
                  type: "textarea",
                  value: item?.description,
                },
                {
                  name: "active",
                  label: "Tampilkan di katalog aktif",
                  type: "checkbox",
                  value: item?.active ?? true,
                  help: item
                    ? "Penghapusan stok salah input dilakukan melalui Koreksi Admin, bukan dengan mengganti jenis/satuan."
                    : undefined,
                },
                ...(item && user.role === "ADMIN"
                  ? [
                      {
                        name: "reason",
                        label: "Alasan koreksi",
                        type: "textarea" as const,
                        required: true,
                        help: "Contoh: kategori dipilih keliru saat input awal.",
                      },
                    ]
                  : []),
                ...(conversion
                  ? [
                      {
                        name: "confirmConversion",
                        label: "Konfirmasi konversi unit menjadi jumlah stok",
                        type: "checkbox" as const,
                        required: true,
                        help: "Saya memastikan barang ini salah tercatat sebagai Equipment. Jumlah dipindahkan satu kali ke Consumable dengan satuan yang sama.",
                      },
                    ]
                  : []),
              ]}
            />
          </section>
        </>
      );
    }
    if (path === "/admin/items" || path === "/me/items") {
      const matching = items.filter(
        (i) =>
          (!query.category || i.categoryId === query.category) &&
          (!query.location ||
            i.locationId === query.location ||
            i.balances.some((b) => b.locationId === query.location) ||
            i.assets.some((a) => a.locationId === query.location)) &&
          (!query.tracking || i.tracking === query.tracking) &&
          (!query.stock ||
            (query.stock === "low"
              ? available(i, query.location).lte(i.minStock)
              : available(i, query.location).gt(0))),
      );
      const page = Math.max(
        1,
        Math.min(Math.ceil(matching.length / 24) || 1, Number(query.page) || 1),
      );
      const filtered = matching.slice((page - 1) * 24, page * 24);
      const url = (overrides: Record<string, string>) =>
        path +
        "?" +
        new URLSearchParams({
          ...Object.fromEntries(
            Object.entries(query).filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === "string",
            ),
          ),
          ...overrides,
        }).toString();
      const categories = masters.filter(
        (m) => m.kind === "category" && m.active,
      );
      return (
        <>
          <Heading
            title={
              scanMissing ? "Kode tidak ditemukan — cari barang" : "Barang"
            }
            description="Komponen, sensor, dan alat kerja tim. Cari barang, lalu cek raknya."
            href={canWrite ? "/admin/items/new" : undefined}
            action="Tambah barang"
          />
          {user.role === "ADMIN" && (
            <Link
              className="button secondary"
              href={
                query.archived === "1"
                  ? "/admin/items"
                  : "/admin/items?archived=1"
              }
            >
              <Archive size={18} aria-hidden />
              {query.archived === "1"
                ? "Kembali ke barang aktif"
                : "Lihat barang diarsipkan"}
            </Link>
          )}
          <details className="panel scanner-disclosure">
            <summary>
              <ScanLine size={22} aria-hidden />
              <span>
                <strong>Pindai QR barang / alat</strong>
                <small>Gunakan kamera atau masukkan kode</small>
              </span>
              <ChevronDown
                size={19}
                className="disclosure-chevron"
                aria-hidden
              />
            </summary>
            <Scanner />
          </details>
          <Form className="catalog-toolbar" action={path}>
            <input type="hidden" name="archived" value={query.archived || ""} />
            <SearchBox value={query.q} />
            <input type="hidden" name="tracking" value={query.tracking || ""} />
            <input type="hidden" name="view" value={query.view || ""} />
            <label className="filter-select">
              <span>Kategori</span>
              <select name="category" defaultValue={query.category || ""}>
                <option value="">Semua kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-select">
              <span>Rak / lokasi</span>
              <select name="location" defaultValue={query.location || ""}>
                <option value="">Semua lokasi</option>
                {options("location").map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <SearchSubmit>
              <SlidersHorizontal size={18} aria-hidden />
              Terapkan
            </SearchSubmit>
          </Form>
          <div className="catalog-controls">
            <div className="filter-chips" aria-label="Jenis tampilan barang">
              {[
                ["", "Semua barang"],
                ["quantity", "Komponen & bahan"],
                ["serialized", "Alat & aset"],
              ].map(([v, label]) => (
                <Link
                  key={v}
                  href={url({ tracking: v, page: "1" })}
                  aria-current={
                    (query.tracking || "") === v ? "page" : undefined
                  }
                >
                  {label}
                </Link>
              ))}
              <Link
                href={url({
                  stock: query.stock === "low" ? "" : "low",
                  page: "1",
                })}
                aria-current={query.stock === "low" ? "page" : undefined}
              >
                Stok menipis
              </Link>
            </div>
            <div className="view-switch" aria-label="Tampilan katalog">
              <Link
                aria-label="Tampilan kartu"
                aria-current={query.view !== "list" ? "page" : undefined}
                href={url({ view: "grid" })}
              >
                <LayoutGrid size={19} aria-hidden />
              </Link>
              <Link
                aria-label="Tampilan daftar"
                aria-current={query.view === "list" ? "page" : undefined}
                href={url({ view: "list" })}
              >
                <List size={20} aria-hidden />
              </Link>
            </div>
          </div>
          <div className="catalog-summary">
            <span>{matching.length} barang ditemukan</span>
            {Object.values(query).some(Boolean) && (
              <Link href={path}>Atur ulang filter</Link>
            )}
          </div>
          {!filtered.length ? (
            <section className="panel">
              <EmptyState
                title={
                  items.length || query.q
                    ? "Barang tidak ditemukan"
                    : "Mulai isi katalog tim"
                }
                description={
                  query.q || query.category || query.location
                    ? "Coba nama lain atau atur ulang filter pencarian."
                    : canWrite
                      ? "Siapkan rak dan kategori di Master Data, lalu tambahkan barang. Foto dapat dilengkapi nanti."
                      : "Katalog sedang disiapkan petugas. Silakan cek kembali nanti."
                }
                href={canWrite && !query.q ? "/admin/items/new" : path}
                action={
                  canWrite && !query.q ? "Tambah barang" : "Lihat semua barang"
                }
              />
            </section>
          ) : (
            <div
              className={`inventory-grid ${query.view === "list" ? "inventory-list" : ""}`}
            >
              {filtered.map((i) => {
                const qty = available(i, query.location),
                  empty = qty.lte(0),
                  low = qty.lte(i.minStock);
                return (
                  <Link
                    className="inventory-card"
                    href={`${base}/items/${i.id}`}
                    key={i.id}
                  >
                    <div className="item-media">
                      <ItemVisual
                        name={`${i.name} ${lookup(i.categoryId)}`}
                        photoId={i.photoId}
                      />
                      <span
                        className={`stock-status ${empty ? "out" : low ? "low" : ""}`}
                      >
                        <span />
                        {empty ? "Habis" : low ? "Menipis" : "Tersedia"}
                      </span>
                    </div>
                    <div className="item-info">
                      <small className="item-code">{i.sku}</small>
                      <h2>{i.name}</h2>
                      <span className="item-category">
                        {lookup(i.categoryId)}
                      </span>
                      <div className="item-stock">
                        <strong>
                          {number(qty)}
                          <small>
                            {i.tracking === "quantity"
                              ? lookup(i.unitId)
                              : "unit"}
                          </small>
                        </strong>
                        <LocationTag>
                          {lookup(query.location || i.locationId)}
                        </LocationTag>
                      </div>
                    </div>
                    <span className="item-open">
                      <span>Lihat barang</span>
                      <ArrowUpRight size={17} aria-hidden />
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
          <div className="pagination">
            {page > 1 && (
              <Link
                className="button secondary"
                href={url({ page: String(page - 1) })}
              >
                Sebelumnya
              </Link>
            )}
            <span>
              Halaman {page} dari {Math.max(1, Math.ceil(matching.length / 24))}
            </span>
            {matching.length > page * 24 && (
              <Link
                className="button secondary"
                href={url({ page: String(page + 1) })}
              >
                Berikutnya
              </Link>
            )}
          </div>
        </>
      );
    }
    if (/^\/admin\/items\/[^/]+\/correct$/.test(path)) {
      const item = await db.item.findUnique({
        where: { id: segments[2] },
        include: {
          balances: true,
          assets: {
            where: { availability: { not: "voided" } },
            orderBy: { tag: "asc" },
          },
        },
      });
      if (!item) notFound();
      const rack = masters.find(
        (m) =>
          m.kind === "location" &&
          m.active &&
          m.id === (query.rack || item.locationId),
      );
      const balance = item.balances.find((b) => b.locationId === rack?.id);
      const current = balance?.onHand.toString() || "0";
      const fractional = !!(
        masters.find((m) => m.id === item.unitId)?.details as {
          fractional?: boolean;
        }
      )?.fractional;
      const editableUnits = item.assets.filter(
        (a) =>
          ["available", "blocked"].includes(a.availability) &&
          !a.loanId &&
          !a.requestId &&
          !a.custodianId,
      );
      return (
        <>
          <Heading
            title="Koreksi Admin"
            description={`${item.sku} · ${item.name}`}
            action="Lihat barang"
            href={`/admin/items/${item.id}`}
            secondary
            actionIcon={<Boxes size={18} aria-hidden />}
          />
          {!item.active ? (
            <section className="panel">
              <h2>Barang sudah diarsipkan</h2>
              <p>
                Barang tidak muncul di katalog aktif. Riwayat dan alasan
                penghapusan tetap tersimpan.
              </p>
              <Link className="button secondary" href="/admin/items">
                Kembali ke daftar barang
              </Link>
            </section>
          ) : (
            <>
              <section className="panel">
                <h2>Perbaiki detail barang</h2>
                <p>
                  Kategori, nama, foto, spesifikasi, dan lokasi default dapat
                  diperbaiki tanpa mengubah saldo. Satuan atau pencatatan hanya
                  bisa diubah sebelum ada transaksi.
                </p>
                <Link
                  className="button secondary"
                  href={`/admin/items/${item.id}/edit`}
                >
                  <Pencil size={18} aria-hidden />
                  Edit detail & kategori
                </Link>
              </section>
              <section className="panel">
                <h2>
                  {item.tracking === "quantity"
                    ? "Sesuaikan jumlah"
                    : "Koreksi unit salah input"}
                </h2>
                {item.tracking === "quantity" ? (
                  <>
                    <p>
                      Masukkan jumlah akhir yang benar pada satu rak. Selisih
                      langsung diposting dan dicatat dalam riwayat.
                    </p>
                    <Form
                      className="filters"
                      action={`/admin/items/${item.id}/correct`}
                    >
                      <label>
                        Rak yang dikoreksi
                        <select name="rack" defaultValue={rack?.id || ""}>
                          {masters
                            .filter((m) => m.kind === "location" && m.active)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.code} · {m.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <SearchSubmit>Tampilkan saldo</SearchSubmit>
                    </Form>
                    {rack ? (
                      <>
                        <p>
                          <strong>
                            Saldo saat ini: {current} {lookup(item.unitId)}
                          </strong>{" "}
                          · Direservasi: {balance?.reserved.toString() || "0"}
                        </p>
                        <ActionForm
                          key={`${item.version}-${rack.id}-${current}`}
                          action="admin-adjust-stock"
                          label="Simpan penyesuaian"
                          base={{
                            id: item.id,
                            version: item.version,
                            locationId: rack.id,
                            expected: current,
                          }}
                          fields={[
                            {
                              name: "target",
                              label: `Jumlah akhir (${lookup(item.unitId)})`,
                              type: "number",
                              min: "0",
                              value: current,
                              fractional,
                              required: true,
                            },
                            {
                              name: "reason",
                              label: "Alasan penyesuaian",
                              type: "textarea",
                              required: true,
                            },
                          ]}
                        />
                      </>
                    ) : (
                      <p>
                        Pilih lokasi aktif melalui Master Data terlebih dahulu.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Jumlah alat mengikuti unit/tag, bukan saldo angka.
                      Batalkan hanya unit yang benar-benar terinput berlebih.
                      Unit yang pernah dipinjam harus mengikuti prosedur aset.
                    </p>
                    <ActionForm
                      key={`unit-${item.version}`}
                      action="admin-void-unit"
                      label="Batalkan unit salah input"
                      base={{ id: item.id, version: item.version }}
                      fields={[
                        {
                          name: "assetId",
                          label: "Unit yang salah input",
                          type: "search",
                          required: true,
                          options: editableUnits.map((a) => ({
                            id: a.id,
                            name: `${a.tag} · ${lookup(a.locationId)}`,
                          })),
                        },
                        {
                          name: "reason",
                          label: "Alasan pembatalan unit",
                          type: "textarea",
                          required: true,
                        },
                      ]}
                    />
                    <Link
                      className="button secondary"
                      href={`/admin/receipts/new?item=${item.id}`}
                    >
                      <Plus size={18} aria-hidden />
                      Tambah unit lewat barang masuk
                    </Link>
                  </>
                )}
              </section>
              <section className="panel" id="hapus-input">
                <details open={query.hapus === "1"}>
                  <summary className="correction-delete">
                    <Archive size={18} aria-hidden />
                    Hapus barang salah input
                    <ChevronDown
                      size={18}
                      className="disclosure-chevron"
                      aria-hidden
                    />
                  </summary>
                  <p>
                    Barang dikeluarkan dari katalog aktif. Seluruh saldo barang
                    ini menjadi nol dan unit tersisa dibatalkan. Riwayat tetap
                    tersimpan. Gunakan hanya untuk salah input, bukan barang
                    hilang atau rusak.
                  </p>
                  <p>
                    Penghapusan ditolak bila masih ada proses, reservasi,
                    pinjaman, instalasi, atau hitung stok berjalan. Barang yang
                    sudah pernah diserahkan atau dipinjam tidak dapat dihapus
                    sebagai salah input awal.
                  </p>
                  <ActionForm
                    key={`archive-${item.version}`}
                    action="admin-archive-item"
                    label="Hapus dari katalog aktif"
                    base={{ id: item.id, version: item.version }}
                    fields={[
                      {
                        name: "confirmation",
                        label: `Ketik SKU ${item.sku} untuk konfirmasi`,
                        required: true,
                      },
                      {
                        name: "reason",
                        label: "Alasan penghapusan",
                        type: "textarea",
                        required: true,
                      },
                    ]}
                  />
                </details>
              </section>
            </>
          )}
        </>
      );
    }
    if (/^\/(admin|me)\/items\/[^/]+$/.test(path)) {
      const item = await db.item.findUnique({
        where: { id: segments[2] },
        include: {
          balances: true,
          assets: { where: { availability: { not: "voided" } } },
        },
      });
      if (!item) notFound();
      return (
        <>
          <Heading
            title={item.name}
            secondary={canWrite}
            actionIcon={
              canWrite ? (
                <Pencil size={18} aria-hidden />
              ) : (
                <Hand size={18} aria-hidden />
              )
            }
            description={`${item.sku} · ${lookup(item.typeId)} · ${lookup(item.categoryId)}`}
            href={
              canWrite
                ? `/admin/items/${item.id}/edit`
                : tech
                  ? `/me/requests/new?item=${item.id}&mode=${item.tracking}`
                  : undefined
            }
            action={
              canWrite
                ? "Edit barang"
                : item.tracking === "quantity"
                  ? "Ambil komponen"
                  : "Pinjam alat"
            }
          />
          <section className="panel item-detail">
            <ItemVisual
              name={`${item.name} ${lookup(item.categoryId)}`}
              photoId={item.photoId}
              large
            />
            <div>
              <div className="detail-status">
                <span
                  className={`badge ${available(item).gt(0) ? "success" : "warning"}`}
                >
                  {available(item).gt(0)
                    ? "Tersedia di gudang"
                    : "Belum tersedia"}
                </span>
                <LocationTag>{lookup(item.locationId)}</LocationTag>
              </div>
              <div className="detail-stock">
                {number(available(item))}
                <small>
                  {item.tracking === "quantity"
                    ? lookup(item.unitId)
                    : "unit tersedia"}
                </small>
              </div>
              <p className="detail-description">
                {item.description ||
                  "Spesifikasi dan foto barang dapat dilengkapi oleh petugas."}
              </p>
              <dl className="data-list">
                <dt>Kategori</dt>
                <dd>{lookup(item.categoryId)}</dd>
                <dt>Penyimpanan</dt>
                <dd>{lookup(item.locationId)}</dd>
                <dt>Pencatatan</dt>
                <dd>
                  {item.tracking === "quantity"
                    ? "Jumlah per satuan · untuk pemakaian komponen/bahan"
                    : "Per unit · untuk alat yang dipinjam dan dikembalikan"}
                </dd>
                <dt>Stok minimum</dt>
                <dd>
                  {number(item.minStock)} {lookup(item.unitId)}
                </dd>
              </dl>
              <div className="detail-actions">
                {user.role === "ADMIN" && item.active && (
                  <Link
                    className="button secondary"
                    href={`/admin/items/${item.id}/correct`}
                  >
                    <SlidersHorizontal size={18} aria-hidden />
                    Koreksi Admin
                  </Link>
                )}
                {canWrite && (
                  <Link
                    className="button"
                    href={`/admin/requests/new?item=${item.id}&mode=${item.tracking}`}
                  >
                    <Hand size={18} aria-hidden />
                    {item.tracking === "quantity"
                      ? "Ambil komponen"
                      : "Pinjam alat"}
                  </Link>
                )}
                {canWrite && (
                  <Link className="button secondary" href="/admin/receipts/new">
                    <ArrowDownToLine size={18} aria-hidden />
                    Catat barang masuk
                  </Link>
                )}
              </div>
            </div>
          </section>
          {!tech && (
            <Link
              className="button secondary"
              href={`/admin/labels?type=ITEM&print=1&ids=${item.id}`}
            >
              <QrCode size={18} aria-hidden />
              Cetak QR barang
            </Link>
          )}
          {item.tracking === "quantity" ? (
            <Table
              headers={["Lokasi", "Fisik layak", "Direservasi", "Tersedia"]}
              rows={item.balances.map((b) => [
                lookup(b.locationId),
                b.onHand.toString(),
                b.reserved.toString(),
                b.onHand.sub(b.reserved).toString(),
              ])}
            />
          ) : (
            <Table
              headers={[
                "Tag / Serial",
                "Kondisi",
                "Teknis",
                "Ketersediaan",
                "Kalibrasi",
                "Label",
              ]}
              rows={item.assets.map((a) => [
                <span key="tag" id={`unit-${a.id}`}>
                  {query.unit === a.id && <strong>Hasil pindai · </strong>}
                  {a.tag} / {a.serial || "—"}
                </span>,
                a.condition,
                a.technical,
                <Badge key="status" value={a.availability} />,
                <DateLabel key="cal" value={a.validUntil} />,
                !tech ? (
                  <Link key="label" href={`/admin/labels?asset=${a.id}`}>
                    Cetak QR
                  </Link>
                ) : (
                  "Hubungi gudang"
                ),
              ])}
            />
          )}
        </>
      );
    }
    if (
      [
        "/admin/receipts/new",
        "/me/requests/new",
        "/admin/requests/new",
      ].includes(path)
    ) {
      const requesting = path !== "/admin/receipts/new";
      if (requesting && user.role === "AUDITOR") notFound();
      const revision =
        requesting && query.revise
          ? await db.document.findUnique({
              where: { id: query.revise },
              include: { lines: true },
            })
          : null;
      if (
        query.revise &&
        (!revision ||
          revision.actorId !== user.id ||
          revision.kind !== "request" ||
          !["submitted", "approved"].includes(revision.status))
      )
        notFound();

      if (!requesting) permit(user, "stock");
      return (
        <>
          <Heading
            title={
              revision
                ? "Revisi " + revision.number
                : requesting
                  ? query.mode === "quantity"
                    ? "Ambil komponen"
                    : query.mode === "serialized"
                      ? "Pinjam alat"
                      : "Ambil komponen / pinjam alat"
                  : "Barang Masuk"
            }
            description={
              requesting
                ? "Pilih barang dan jumlahnya. Petugas akan menyiapkan barang setelah disetujui."
                : "Pilih SKU yang telah disiapkan. Simpan draft, lalu tinjau dan posting penerimaan."
            }
          />
          {requesting && !revision && (
            <nav
              className="filter-chips request-mode"
              aria-label="Kebutuhan barang"
            >
              <Link
                href={`${base}/requests/new?mode=quantity`}
                aria-current={query.mode === "quantity" ? "page" : undefined}
              >
                <CircuitBoard size={18} aria-hidden />
                Ambil komponen
              </Link>
              <Link
                href={`${base}/requests/new?mode=serialized`}
                aria-current={query.mode === "serialized" ? "page" : undefined}
              >
                <Wrench size={18} aria-hidden />
                Pinjam alat
              </Link>
            </nav>
          )}
          <section className="panel">
            {!selectableItems.length ? (
              <>
                <p>
                  Belum ada katalog barang. Siapkan master dan SKU terlebih
                  dahulu.
                </p>
                <Link href="/admin/masters">Buka Master Data</Link>
              </>
            ) : (
              <ActionForm
                key={`${query.mode || "all"}/${query.item || "new"}/${revision?.id || "new"}`}
                action={
                  revision
                    ? "revise-request"
                    : requesting
                      ? "request"
                      : "receipt"
                }
                base={
                  revision
                    ? {
                        id: revision.id,
                        targetLocationText: revision.targetLocationText || "",
                      }
                    : {}
                }
                initialLines={
                  revision
                    ? revision.lines.map((l) => ({
                        itemId: l.itemId,
                        locationId: l.locationId,
                        quantity: l.quantity.toString(),
                      }))
                    : query.item &&
                        selectableItems.some((i) => i.id === query.item)
                      ? [
                          {
                            itemId: query.item,
                            locationId: selectableItems.find(
                              (i) => i.id === query.item,
                            )!.locationId,
                            quantity: "1",
                          },
                        ]
                      : undefined
                }
                label={requesting ? "Kirim permintaan" : "Simpan Draft"}
                items={
                  serialize(
                    selectableItems
                      .filter(
                        (i) =>
                          !requesting ||
                          !["quantity", "serialized"].includes(
                            query.mode || "",
                          ) ||
                          i.tracking === query.mode,
                      )
                      .map((i) => ({
                        id: i.id,
                        name: i.name,
                        sku: i.sku,
                        tracking: i.tracking,
                        unitId: i.unitId,
                        locationId: i.locationId,
                        ...(requesting
                          ? {
                              stockLocations: masters
                                .filter(
                                  (m) => m.kind === "location" && m.active,
                                )
                                .map((m) => ({
                                  id: m.id,
                                  name: m.code + " - " + m.name,
                                  available:
                                    i.tracking === "quantity"
                                      ? i.balances
                                          .filter((b) => b.locationId === m.id)
                                          .reduce(
                                            (n, b) =>
                                              n +
                                              Number(b.onHand) -
                                              Number(b.reserved),
                                            0,
                                          )
                                      : i.assets.filter(
                                          (a) =>
                                            a.locationId === m.id &&
                                            a.availability === "available" &&
                                            eligible(a),
                                        ).length,
                                }))
                                .filter((l) => l.available > 0),
                            }
                          : {}),
                        photoId: i.photoId,
                        unitName: lookup(i.unitId),
                        categoryName: lookup(i.categoryId),
                        specifications: i.description,
                        fractional: !!(
                          masterById.get(i.unitId)?.details as {
                            fractional?: boolean;
                          }
                        )?.fractional,
                      })),
                  ) as CatalogItem[]
                }
                locations={options("location")}
                fields={[
                  select(
                    "projectId",
                    requesting ? "Proyek / pekerjaan" : "Proyek (opsional)",
                    "project",
                    requesting,
                    revision?.projectId || "",
                  ),
                  ...(requesting
                    ? [
                        select(
                          "targetLocationId",
                          "Lokasi penggunaan",
                          "location",
                          false,
                          revision?.targetLocationId || "",
                        ),
                      ]
                    : []),
                  {
                    name: "purpose",
                    label: requesting
                      ? "Tujuan penggunaan"
                      : "Sumber/supplier dan keterangan penerimaan",
                    type: "textarea",
                    required: true,
                    value: revision?.purpose || "",
                  },
                  { name: "reference", label: "Referensi" },
                  ...(requesting && query.mode !== "quantity"
                    ? [
                        {
                          name: "dueAt",
                          label: "Rencana tanggal kembali",
                          type: "date",
                          required: query.mode === "serialized",
                        } as Field,
                      ]
                    : []),
                ]}
              />
            )}
          </section>
        </>
      );
    }
    if (
      [
        "/admin/receipts",
        "/admin/requests",
        "/me/pickups",
        "/me/history",
      ].includes(path)
    ) {
      const docs = await db.document.findMany({
        where: {
          ...scope,
          ...(path === "/admin/receipts"
            ? { kind: "receipt" }
            : path === "/me/pickups"
              ? { kind: "request", status: "approved" }
              : path === "/me/history"
                ? {}
                : { kind: "request" }),
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return (
        <>
          <Heading
            title={
              path === "/admin/receipts"
                ? "Barang Masuk"
                : path === "/me/pickups"
                  ? "Ambil Barang"
                  : path === "/me/history"
                    ? "Riwayat Anda"
                    : "Persetujuan Request"
            }
            description="Buka transaksi untuk melihat detail dan tindakan yang tersedia."
            href={
              path === "/admin/receipts" ? "/admin/receipts/new" : undefined
            }
            action="Tambah Penerimaan"
            actionIcon={<ArrowDownToLine size={18} aria-hidden />}
          />
          {path === "/me/pickups" && <Scanner />}
          <Table
            headers={["Nomor", "Jenis", "Tanggal", "Status", "Aksi"]}
            rows={docs.map((d) => [
              d.number,
              d.kind,
              <DateLabel key="date" value={d.createdAt} />,
              <Badge key="state" value={d.status} />,
              <Link
                key={d.id}
                href={`${tech ? "/me/requests" : d.kind === "receipt" ? "/admin/receipts" : "/admin/requests"}/${d.id}`}
              >
                Lihat
              </Link>,
            ])}
          />
        </>
      );
    }
    if (
      /^\/(admin\/(receipts|requests|issues)|me\/requests)\/[^/]+$/.test(path)
    ) {
      const doc = await db.document.findUnique({
        where: { id: segments[2] },
        include: { lines: true },
      });
      if (!doc) notFound();
      own(user, doc.actorId);
      const assets = await db.asset.findMany({ where: { requestId: doc.id } });
      const itemName = (i: string) => items.find((x) => x.id === i)?.name || i;
      return (
        <>
          <Heading
            title={doc.number}
            description={`${doc.purpose} · ${lookup(doc.projectId)}`}
          />
          <section className="panel">
            <Badge value={doc.status} />
            <dl className="data-list">
              <dt>Waktu</dt>
              <dd>
                <DateLabel value={doc.createdAt} />
              </dd>
              <dt>Rencana kembali</dt>
              <dd>
                <DateLabel value={doc.dueAt} dateOnly={doc.dueDateOnly} />
              </dd>
              <dt>Lokasi penggunaan</dt>
              <dd>{doc.targetLocationText || lookup(doc.targetLocationId)}</dd>
              <dt>Alasan keputusan</dt>
              <dd>{doc.reason || "—"}</dd>
            </dl>
            <Table
              headers={[
                "Barang",
                "Lokasi",
                "Diminta",
                "Disetujui",
                "Diserahkan",
                "Kembali",
                "Waste",
                ...(doc.kind === "receipt"
                  ? ["Tag internal", "Nomor seri pabrikan"]
                  : []),
              ]}
              rows={doc.lines.map((l) => [
                itemName(l.itemId),
                lookup(l.locationId),
                l.quantity.toString(),
                l.approved.toString(),
                l.fulfilled.toString(),
                l.returned.toString(),
                l.waste.toString(),
                ...(doc.kind === "receipt"
                  ? [
                      String((l.details as { tag?: string }).tag || "—"),
                      String((l.details as { serial?: string }).serial || "—"),
                    ]
                  : []),
              ])}
            />
          </section>
          {doc.kind === "receipt" && doc.status === "draft" && canWrite && (
            <section className="panel">
              <h2>Tinjau posting</h2>
              <p>
                Posting akan menambah stok fisik atau membuat unit unik.
                Pastikan jumlah, lokasi dan identitas unit sesuai penerimaan.
              </p>
              <ActionForm
                action="post-receipt"
                label="Posting Penerimaan"
                base={{ id: doc.id }}
              />
            </section>
          )}
          {doc.kind === "request" &&
            doc.status === "submitted" &&
            user.role === "WAREHOUSE" &&
            doc.actorId !== user.id && (
              <div className="columns">
                <section className="panel">
                  <h2>Persetujuan</h2>
                  <p>Persetujuan hanya mereservasi barang.</p>
                  <ActionForm
                    action="approve"
                    label="Setujui Request"
                    base={{ id: doc.id }}
                    fields={[
                      ...doc.lines.map(
                        (l) =>
                          ({
                            name: `approved.${l.id}`,
                            label: `Jumlah disetujui: ${itemName(l.itemId)}`,
                            type: "number",
                            fractional: fractional(l.itemId),
                            value: l.quantity.toString(),
                            required: true,
                          }) as Field,
                      ),
                      {
                        name: "reason",
                        label: "Alasan (wajib bila jumlah berubah)",
                        type: "textarea",
                      },
                    ]}
                  />
                </section>
                <section className="panel">
                  <h2>Tolak Request</h2>
                  <ActionForm
                    action="reject"
                    label="Tolak Request"
                    base={{ id: doc.id }}
                    fields={[
                      {
                        name: "reason",
                        label: "Alasan penolakan",
                        type: "textarea",
                        required: true,
                      },
                    ]}
                  />
                </section>
              </div>
            )}
          {doc.status === "approved" &&
            doc.actorId === user.id &&
            !doc.acknowledgedAt && (
              <section className="panel">
                <h2>Konfirmasi penerima</h2>
                <p>
                  Saya telah meninjau barang/unit dan kondisi awal bersama
                  petugas. Posting penyerahan tetap dilakukan petugas gudang.
                </p>
                <ActionForm
                  action="acknowledge"
                  label="Konfirmasi Penerimaan"
                  base={{ id: doc.id }}
                />
              </section>
            )}
          {doc.status === "submitted" &&
            user.role === "ADMIN" &&
            user.emergencyIssue &&
            doc.actorId !== user.id &&
            doc.lines.every(
              (l) =>
                items.find((i) => i.id === l.itemId)?.tracking === "quantity",
            ) && (
              <section className="panel">
                <h2>Pengeluaran Darurat</h2>
                <p>
                  Override persetujuan normal. Penerima tetap wajib mengakui dan
                  petugas tetap memposting issue; keputusan masuk daftar review.
                </p>
                <ActionForm
                  action="emergency-approve"
                  label="Catat Override & Reservasi"
                  base={{ id: doc.id }}
                  fields={[
                    {
                      name: "reason",
                      label: "Alasan darurat dan dasar kewenangan",
                      type: "textarea",
                      required: true,
                    },
                  ]}
                />
              </section>
            )}
          {doc.actorId === user.id &&
            tech &&
            ["submitted", "approved"].includes(doc.status) && (
              <section className="panel">
                <h2>Perubahan Request</h2>
                <p>
                  Revisi melepas reservasi lama dan meminta persetujuan baru.
                  Riwayat awal tetap tersimpan.
                </p>
                <Link href={`/me/requests/new?revise=${doc.id}`}>
                  Buat Revisi Request
                </Link>
                <ActionForm
                  action="cancel"
                  label="Batalkan Request"
                  base={{ id: doc.id }}
                  fields={[
                    {
                      name: "reason",
                      label: "Alasan pembatalan",
                      required: true,
                    },
                  ]}
                />
              </section>
            )}
          {doc.status === "approved" && canWrite && (
            <section className="panel">
              <h2>Posting serah terima</h2>
              <p>
                Memerlukan konfirmasi pemohon, reservasi aktif, pemeriksaan
                kondisi dan kalibrasi saat ini.
              </p>
              <ActionForm
                action={
                  items.find((i) => i.id === doc.lines[0]?.itemId)?.tracking ===
                  "serialized"
                    ? "checkout"
                    : "issue"
                }
                label="Posting Penyerahan"
                base={{ id: doc.id }}
                fields={assets
                  .filter(
                    (a) =>
                      a.requestId === doc.id && a.availability === "reserved",
                  )
                  .flatMap((a) => [
                    {
                      name: `conditions.${a.id}`,
                      label: `${a.tag}: kondisi saat serah`,
                      type: "select" as const,
                      options: ["Baru", "Baik"].map((v) => ({
                        id: v,
                        name: v,
                      })),
                      required: true,
                    },
                    {
                      name: `completeness.${a.id}`,
                      label: `${a.tag}: kelengkapan terverifikasi`,
                      required: true,
                      help: "Catat komponen/aksesori yang ikut diserahkan.",
                    },
                  ])}
              />
            </section>
          )}
          {doc.status === "fulfilled" &&
            doc.lines.some((l) => l.fulfilled.gt(0)) && (
              <section className="panel">
                <h2>Pengembalian sisa / waste consumable</h2>
                {doc.lines
                  .filter(
                    (l) =>
                      items.find((i) => i.id === l.itemId)?.tracking ===
                      "quantity",
                  )
                  .map((l) => (
                    <ActionForm
                      key={l.id}
                      action="consumable-return"
                      label={
                        canWrite
                          ? "Terima Sisa Layak"
                          : "Ajukan Pengembalian Sisa"
                      }
                      base={{ lineId: l.id, receive: canWrite }}
                      fields={[
                        {
                          name: "quantity",
                          label: `Sisa layak: ${itemName(l.itemId)}`,
                          type: "number",
                          fractional: fractional(l.itemId),
                          min: fractional(l.itemId) ? "0.0001" : "1",
                          required: true,
                        },
                        { name: "reason", label: "Keterangan", required: true },
                      ]}
                    />
                  ))}
              </section>
            )}
        </>
      );
    }
    if (
      path === "/admin/loans" ||
      path === "/admin/returns" ||
      path === "/me/loans"
    ) {
      const loans = await db.loan.findMany({
        where: {
          ...(tech ? { borrowerId: user.id } : {}),
          ...(query.overdue
            ? { status: "active", dueAt: { lt: new Date() } }
            : {}),
        },
        include: { lines: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return (
        <>
          <Heading
            title={
              path === "/admin/returns"
                ? "Penerimaan & Pemeriksaan"
                : "Pinjaman"
            }
            description="Lihat alat yang dipinjam dan proses pengembaliannya."
          />
          <Table
            headers={[
              "LOAN",
              "Jatuh tempo",
              "Belum kembali",
              "Menunggu periksa",
              "Status",
              "Aksi",
            ]}
            rows={loans.map((l) => [
              l.number,
              <DateLabel key="date" value={l.dueAt} dateOnly={l.dueDateOnly} />,
              l.lines.filter((x) => !x.receivedAt).length,
              l.lines.filter((x) => x.receivedAt && !x.inspectedAt).length,
              <Badge key="status" value={l.status} />,
              <Link key={l.id} href={`${base}/loans/${l.id}`}>
                Lihat
              </Link>,
            ])}
          />
        </>
      );
    }
    if (/^\/(admin\/(loans|returns)|me\/loans)\/[^/]+$/.test(path)) {
      const loan = await db.loan.findUnique({
        where: { id: segments[2] },
        include: {
          lines: true,
          events: { orderBy: { createdAt: "asc" } },
          versions: { orderBy: { version: "desc" } },
        },
      });
      if (!loan) notFound();
      own(user, loan.borrowerId);
      const eventActors = await db.user.findMany({
        where: { id: { in: loan.events.map((e) => e.actorId) } },
        select: { id: true, name: true },
      });
      const eventNames: Record<string, string> = {
        checkout: "Serah terima",
        "request-return": "Pengajuan kembali",
        "receive-return": "Terima fisik",
        inspect: "Pemeriksaan",
        "correct-loan": "Koreksi",
        "close-exception": "Penutupan pengecualian",
      };
      const assets = await db.asset.findMany({
        where: { id: { in: loan.lines.map((l) => l.assetId) } },
      });
      const outstanding = loan.lines.filter((l) => !l.receivedAt).length;
      const pending = loan.lines.filter(
        (l) => l.receivedAt && !l.inspectedAt,
      ).length;
      return (
        <>
          <Heading
            title={loan.number}
            description="Bukti awal dipertahankan. Penerimaan fisik dan inspeksi adalah dua tahap terpisah."
          />
          <div className="stats">
            {[
              ["Diserahkan", loan.lines.length],
              ["Belum Kembali", outstanding],
              ["Menunggu Pemeriksaan", pending],
            ].map(([label, n]) => (
              <div className="stat" key={label}>
                {label}
                <strong>{n}</strong>
              </div>
            ))}
          </div>
          <section className="panel">
            <div className="actions">
              <Badge value={loan.status} />
              {outstanding > 0 && outstanding < loan.lines.length && (
                <span className="badge">Dikembalikan Sebagian</span>
              )}
              {pending > 0 && <Badge value="pending_inspection" />}
              {outstanding > 0 && loan.dueAt < new Date() && (
                <span className="badge danger">Overdue</span>
              )}
            </div>
            <p>
              Rencana kembali:{" "}
              <DateLabel value={loan.dueAt} dateOnly={loan.dueDateOnly} />
            </p>
            <p>
              Lokasi penggunaan:{" "}
              {String(
                (loan.snapshot as { usageLocation?: { name?: string } })
                  .usageLocation?.name || "Belum dicatat",
              )}
            </p>
            <Table
              headers={[
                "Tag",
                "Kondisi",
                "Diterima fisik",
                "Diperiksa",
                "Ketersediaan",
              ]}
              rows={loan.lines.map((l) => {
                const a = assets.find((a) => a.id === l.assetId);
                return [
                  a?.tag,
                  a?.condition,
                  <DateLabel key="received" value={l.receivedAt} />,
                  <DateLabel key="inspected" value={l.inspectedAt} />,
                  <Badge key="state" value={a?.availability || ""} />,
                ];
              })}
            />
          </section>
          {loan.status === "active" && (tech || canWrite) && (
            <section className="panel loan-return-panel">
              <h2>{tech ? "Pengembalian alat" : "Terima Fisik / Inspeksi"}</h2>
              <p className="loan-return-help">
                {tech
                  ? "Pilih unit untuk mengajukan pengembalian. Alat akan diterima dan diperiksa oleh petugas gudang."
                  : "Pilih unit untuk mencatat penerimaan fisik atau hasil pemeriksaan."}
              </p>
              {loan.lines
                .filter((l) => (tech ? !l.receivedAt : !l.inspectedAt))
                .map((l) => (
                  <details key={l.id} className="loan-return-option">
                    <summary>
                      <RotateCcw size={22} aria-hidden />
                      <span>
                        <strong>
                          {tech
                            ? "Ajukan pengembalian"
                            : l.receivedAt
                              ? "Isi hasil pemeriksaan"
                              : "Terima fisik alat"}
                        </strong>
                        <small>
                          Unit {assets.find((a) => a.id === l.assetId)?.tag}
                        </small>
                      </span>
                      <ChevronDown
                        size={20}
                        className="loan-return-chevron"
                        aria-hidden
                      />
                    </summary>
                    <div className="loan-return-form">
                      <ActionForm
                        action={
                          tech
                            ? "request-return"
                            : l.receivedAt
                              ? "inspect"
                              : "receive-return"
                        }
                        label={
                          tech
                            ? "Ajukan Pengembalian"
                            : l.receivedAt
                              ? "Simpan Hasil Pemeriksaan"
                              : "Terima Fisik"
                        }
                        base={{ id: loan.id, assetIds: [l.assetId] }}
                        fields={[
                          {
                            name: "condition",
                            label: "Kondisi aktual",
                            type: "select",
                            options: [
                              "Baik",
                              "Rusak Ringan",
                              "Rusak Berat",
                              "Perlu Kalibrasi",
                            ].map((v) => ({ id: v, name: v })),
                            value: "Baik",
                            required: true,
                          },
                          {
                            name: "reason",
                            label: "Kondisi, kelengkapan dan catatan",
                            type: "textarea",
                          },
                          {
                            name: "photoId",
                            label: "Foto masalah (wajib bila bermasalah)",
                            type: "photo",
                          },
                        ]}
                      />
                    </div>
                  </details>
                ))}
            </section>
          )}
          <section className="panel">
            <h2>Bukti dan versi</h2>
            <Table
              headers={["Versi", "Tanggal", "Status", "Arsip"]}
              rows={loan.versions.map((v) => [
                v.version,
                <DateLabel key="date" value={v.createdAt} />,
                <Badge key="status" value={v.status} />,
                v.status === "ready" ? (
                  <a key="file" href={`/api/documents/${v.id}`}>
                    Unduh PDF {v.version === 1 ? "Awal" : "Versi " + v.version}
                  </a>
                ) : v.status === "failed" ? (
                  <div key="retry">
                    <p>Bukti gagal dibuat. Transaksi tetap tercatat.</p>
                    {canWrite && (
                      <ActionForm
                        action="retry-pdf"
                        label="Ulangi Pembuatan PDF"
                        base={{ id: v.id }}
                      />
                    )}
                  </div>
                ) : (
                  "Bukti sedang diproses; checkout tetap sah."
                ),
              ])}
            />
          </section>
          <section className="panel">
            <h2>Riwayat kejadian</h2>
            <Table
              headers={["Waktu", "Kejadian", "Aktor"]}
              rows={loan.events.map((e) => [
                <DateLabel key="date" value={e.createdAt} />,
                eventNames[e.type] || e.type,
                eventActors.find((a) => a.id === e.actorId)?.name || e.actorId,
              ])}
            />
          </section>
          {canWrite && (
            <section className="panel">
              <h2>Koreksi historis beralasan</h2>
              <ActionForm
                action="correct-loan"
                label="Catat Koreksi & Versi Baru"
                base={{ id: loan.id }}
                fields={[
                  {
                    name: "reason",
                    label: "Alasan dan uraian koreksi",
                    type: "textarea",
                    required: true,
                  },
                ]}
              />
            </section>
          )}
        </>
      );
    }
    const transferAssets =
      path === "/admin/transfers"
        ? await db.asset.findMany({
            where: { availability: { in: ["available", "blocked"] } },
            orderBy: { tag: "asc" },
          })
        : [];
    if (path === "/admin/transfers")
      return (
        <>
          <Heading
            title="Transfer Lokasi"
            description="Asal dan tujuan dicatat atomik; total barang perusahaan tetap."
          />
          <section className="panel">
            <ActionForm
              action="transfer"
              fields={[
                {
                  name: "itemId",
                  label: "Barang",
                  type: "select",
                  options: items.map((i) => ({
                    id: i.id,
                    name: i.sku + " — " + i.name,
                    details: {
                      fractional: fractional(i.id),
                      tracking: i.tracking,
                    },
                  })),
                  required: true,
                },
                select("sourceId", "Lokasi asal", "location"),
                select("targetId", "Lokasi tujuan", "location"),
                {
                  name: "assetIds",
                  label: "Unit alat",
                  type: "multiselect",
                  options: transferAssets.map((a) => ({
                    id: a.id,
                    name: a.tag + " / " + lookup(a.locationId),
                    details: { itemId: a.itemId, locationId: a.locationId },
                  })),
                  help: "Pilih unit yang sesuai barang dan lokasi asal. Jumlah harus sama dengan banyaknya unit.",
                },
                {
                  name: "quantity",
                  label: "Jumlah",
                  type: "number",
                  required: true,
                },
                {
                  name: "reason",
                  label: "Alasan/referensi",
                  type: "textarea",
                  required: true,
                },
              ]}
            />
          </section>
        </>
      );
    if (path === "/admin/stocktakes") {
      const [stockBalances, stockAssets] = await Promise.all([
        db.balance.groupBy({ by: ["locationId"], _count: true }),
        db.asset.groupBy({
          by: ["locationId"],
          where: { availability: { in: ["available", "blocked"] } },
          _count: true,
        }),
      ]);
      const docs = await db.document.findMany({
        where: { kind: "stocktake" },
        orderBy: { createdAt: "desc" },
      });
      return (
        <>
          <Heading
            title="Hitung stok"
            description="Pilih rak tepat yang dihitung. Rak anak tidak otomatis ikut. Selama sesi, pergerakan pada lokasi ditahan hingga review atau pembatalan."
          />
          <section className="panel">
            <ActionForm
              action="stocktake"
              label="Mulai Sesi & Bekukan Lokasi"
              fields={[
                {
                  name: "locationId",
                  label: "Rak yang dihitung",
                  type: "select",
                  required: true,
                  options: options("location").map((l) => ({
                    ...l,
                    name:
                      l.name +
                      " - " +
                      (stockBalances.find((b) => b.locationId === l.id)
                        ?._count || 0) +
                      " SKU jumlah / " +
                      (stockAssets.find((a) => a.locationId === l.id)?._count ||
                        0) +
                      " unit",
                  })),
                },
                {
                  name: "reason",
                  label: "Tujuan/periode hitung",
                  required: true,
                },
              ]}
            />
          </section>
          <Table
            headers={["Sesi", "Lokasi", "Status", "Detail"]}
            rows={docs.map((d) => [
              d.number,
              lookup(d.locationId),
              <Badge key="state" value={d.status} />,
              <Link key={d.id} href={`/admin/stocktakes/${d.id}`}>
                Buka
              </Link>,
            ])}
          />
        </>
      );
    }
    if (/^\/admin\/stocktakes\/[^/]+$/.test(path)) {
      const d = await db.document.findUnique({
        where: { id: segments[2] },
        include: { lines: true },
      });
      if (!d || d.kind !== "stocktake") notFound();
      const foundUnits =
        d.status === "draft" && canWrite
          ? await db.asset.findMany({
              where: {
                locationId: d.locationId!,
                availability: { in: ["available", "blocked"] },
              },
              select: { id: true, tag: true },
            })
          : [];
      const findings = await db.record.findMany({
        where: { kind: "stocktake_finding", referenceId: d.id },
        orderBy: { createdAt: "asc" },
      });
      return (
        <>
          <Heading
            title={d.number}
            description={`Lokasi: ${lookup(d.locationId)}. Reviewer berbeda dari pembuat sesi.`}
          />
          <Badge value={d.status} />
          <section className="panel">
            <Table
              headers={["Barang", "Satuan", "Saldo snapshot", "Hasil hitung"]}
              rows={d.lines.map((l) => [
                (items.find((i) => i.id === l.itemId)?.name || l.itemId) +
                  ((l.details as { tag?: string }).tag
                    ? " · " + (l.details as { tag: string }).tag
                    : ""),
                l.assetId
                  ? "unit"
                  : lookup(items.find((i) => i.id === l.itemId)?.unitId),
                l.quantity.toString(),
                String(
                  (l.details as { count?: string }).count ?? "Belum dihitung",
                ),
              ])}
            />
            {d.status === "draft" && canWrite && (
              <section>
                <h2>Barang temuan</h2>
                <p>
                  Tambahkan SKU dari katalog. Saldo belum berubah sampai hasil
                  ditinjau dan diposting. Unit dari rak lain atau belum dikenal
                  dicatat untuk tindak lanjut, bukan otomatis tersedia.
                </p>
                <ActionForm
                  action="stocktake-add-item"
                  label="Tambahkan barang temuan"
                  base={{ id: d.id }}
                  fields={[
                    {
                      name: "itemId",
                      label: "Barang / SKU",
                      type: "search",
                      required: true,
                      options: items
                        .filter((i) => i.active)
                        .map((i) => ({
                          id: i.id,
                          name: i.sku + " - " + i.name,
                        })),
                    },
                    {
                      name: "assetId",
                      label: "Identitas unit (untuk sensor/alat)",
                      type: "search",
                      options: foundUnits.map((a) => ({
                        id: a.id,
                        name: a.tag,
                      })),
                    },
                    {
                      name: "reason",
                      label: "Alasan dan sumber temuan",
                      type: "textarea",
                      required: true,
                    },
                  ]}
                />
                <details>
                  <summary>Catat unit tidak dikenal atau berbeda rak</summary>
                  <ActionForm
                    action="stocktake-finding"
                    label="Simpan temuan untuk tindak lanjut"
                    base={{ id: d.id }}
                    fields={[
                      {
                        name: "reason",
                        label:
                          "Tag/ciri unit, rak asal dan tindak lanjut registrasi/penerimaan/transfer",
                        type: "textarea",
                        required: true,
                      },
                    ]}
                  />
                </details>
              </section>
            )}
            {findings.map((f) => (
              <p key={f.id}>
                Temuan tertahan:{" "}
                {String((f.payload as { reason: string }).reason)}. Selesaikan
                melalui registrasi/penerimaan atau transfer setelah lokasi
                dibuka kembali.
              </p>
            ))}
            {d.status === "draft" && canWrite && d.lines.length > 0 && (
              <ActionForm
                action="count-stocktake"
                label="Ajukan Hasil Hitung"
                base={{ id: d.id }}
                fields={[
                  ...d.lines.map(
                    (l) =>
                      ({
                        name: `counts.${l.id}`,
                        label:
                          (items.find((i) => i.id === l.itemId)?.name ||
                            l.itemId) +
                          (l.assetId
                            ? " · " +
                              (l.details as { tag: string }).tag +
                              " (hadir 1 / hilang 0)"
                            : ""),
                        type: "number",
                        fractional: !l.assetId && fractional(l.itemId),
                        required: true,
                      }) as Field,
                  ),
                  {
                    name: "reason",
                    label: "Catatan/alasan selisih",
                    required: true,
                  },
                ]}
              />
            )}
            {d.status === "review" &&
              ["WAREHOUSE", "AUDITOR"].includes(user.role) &&
              d.actorId !== user.id && (
                <ActionForm
                  action="post-stocktake"
                  label="Review & Posting Adjustment"
                  base={{ id: d.id }}
                  fields={[
                    {
                      name: "reason",
                      label: "Alasan persetujuan",
                      required: true,
                    },
                  ]}
                />
              )}
            {["draft", "review"].includes(d.status) && canWrite && (
              <ActionForm
                action="cancel-stocktake"
                label="Batalkan sesi & buka lokasi"
                base={{ id: d.id }}
                fields={[
                  {
                    name: "reason",
                    label: "Alasan pembatalan",
                    required: true,
                  },
                ]}
              />
            )}
          </section>
        </>
      );
    }
    if (
      path === "/admin/maintenance" ||
      path === "/admin/incidents" ||
      path === "/me/incidents/new"
    ) {
      const assets = await db.asset.findMany({
        where: tech
          ? { custodianId: user.id }
          : path.includes("maintenance")
            ? {
                item: {
                  typeId: {
                    in: masters
                      .filter(
                        (m) =>
                          m.kind === "type" &&
                          ["SENSOR", "PRODUCT"].includes(m.code),
                      )
                      .map((m) => m.id),
                  },
                },
                availability: { in: ["available", "blocked", "installed"] },
              }
            : {},
        include: { item: { select: { name: true, sku: true } } },
        orderBy: { tag: "asc" },
      });
      const records = await db.record.findMany({
        where: {
          kind: path.includes("maintenance") ? "maintenance" : "incident",
          ...scope,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return (
        <>
          <Heading
            title={
              path.includes("maintenance")
                ? "Perawatan & Kalibrasi"
                : "Laporkan Masalah"
            }
            description="Tindakan, hasil dan bukti per unit. Unit bermasalah tidak otomatis tersedia."
          />
          <section className="panel">
            <ActionForm
              action={path.includes("maintenance") ? "maintenance" : "incident"}
              fields={[
                {
                  name: "assetId",
                  label: path.includes("maintenance")
                    ? "Sensor / produk jadi"
                    : "Unit",
                  type: "search",
                  options: assets.map((a) => ({
                    id: a.id,
                    name:
                      a.tag +
                      " - " +
                      a.item.name +
                      " - " +
                      lookup(a.locationId) +
                      " - " +
                      (labels[a.availability] || a.availability),
                    details: { calibrationRequired: a.calibrationRequired },
                  })),
                  required: true,
                },
                ...(path.includes("maintenance")
                  ? [
                      {
                        name: "result",
                        label: "Hasil/tindakan",
                        type: "select",
                        options: [
                          { id: "pass", name: "Lulus & Release" },
                          { id: "fail", name: "Gagal" },
                          { id: "blocked", name: "Blokir" },
                          { id: "installed", name: "Terpasang" },
                        ],
                        required: true,
                      } as Field,
                      {
                        name: "method",
                        label: "Metode/standar/buffer",
                        type: "text",
                      } as Field,
                      {
                        name: "validUntil",
                        label: "Berlaku sampai",
                        type: "datetime-local",
                      } as Field,
                      select("projectId", "Proyek instalasi", "project", false),
                    ]
                  : []),
                {
                  name: "reason",
                  label: "Kronologi, hasil dan tindak lanjut",
                  type: "textarea",
                  required: true,
                },
                { name: "photoId", label: "Foto bukti", type: "photo" },
              ]}
            />
          </section>
          <Table
            headers={["Waktu", "Jenis", "Status"]}
            rows={records.map((r) => [
              <DateLabel key="date" value={r.createdAt} />,
              r.kind,
              <Badge key="state" value={r.status} />,
            ])}
          />
        </>
      );
    }
    if (
      path === "/admin/consumable-returns" ||
      path === "/me/consumable-returns/new"
    ) {
      const lines = await db.line.findMany({
        where: {
          fulfilled: { gt: 0 },
          document: { ...scope, kind: "request" },
        },
        include: { document: true },
        take: 100,
      });
      const records = await db.record.findMany({
        where: { kind: "consumable-return", status: "open", ...scope },
      });
      return (
        <>
          <Heading
            title="Pengembalian Sisa"
            description="Sisa layak diterima petugas sebelum menambah stok; waste tidak mengurangi stok dua kali."
          />
          <Table
            headers={[
              "Transaksi",
              "Barang",
              "Diserahkan",
              "Kembali/Waste",
              "Aksi",
            ]}
            rows={lines
              .filter(
                (l) =>
                  items.find((i) => i.id === l.itemId)?.tracking === "quantity",
              )
              .map((l) => [
                l.document.number,
                items.find((i) => i.id === l.itemId)?.name,
                l.fulfilled.toString(),
                `${l.returned} / ${l.waste}`,
                <Link key={l.id} href={`${base}/requests/${l.documentId}`}>
                  Proses Sisa
                </Link>,
              ])}
          />
          {canWrite &&
            records.map((r) => (
              <section className="panel" key={r.id}>
                <h2>Pengajuan sisa {r.id}</h2>
                <ActionForm
                  action="receive-consumable"
                  label="Terima Sisa Layak"
                  base={{ id: r.id }}
                  fields={[
                    {
                      name: "reason",
                      label: "Hasil pemeriksaan kelayakan",
                      required: true,
                    },
                  ]}
                />
              </section>
            ))}
        </>
      );
    }
    if (path === "/notifications") {
      const rows = await db.notification.findMany({
        where: { recipientId: user.id },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return (
        <>
          <Heading
            title="Notifikasi"
            description="Pengingat pinjaman, kalibrasi dan stok minimum."
          />
          <Table
            headers={["Waktu", "Pengingat", "Detail", "Status"]}
            rows={rows.map((r) => [
              <DateLabel key="date" value={r.createdAt} />,
              r.message,
              <Link key={r.id} href={r.path}>
                Buka
              </Link>,
              r.readAt ? (
                "Sudah dibaca"
              ) : (
                <ActionForm
                  key="read"
                  action="notification-read"
                  label="Tandai Dibaca"
                  base={{ id: r.id }}
                />
              ),
            ])}
          />
        </>
      );
    }
    if (/^\/admin\/assets\/[^/]+$/.test(path)) {
      const asset = await db.asset.findUnique({ where: { id: segments[2] } });
      if (!asset) notFound();
      redirect(`/admin/items/${asset.itemId}`);
    }
    if (path === "/admin/users") {
      permit(user, "users");
      const users = await db.user.findMany({
        where: { role: { not: "SYSTEM" } },
        orderBy: { name: "asc" },
      });
      const editing = users.find(
        (u) => u.id === query.edit && u.id !== user.id,
      );
      return (
        <>
          <Heading
            title="Pengguna & Hak Akses"
            description="Penonaktifan/perubahan role mencabut session dan dicatat di audit."
          />
          <Table
            headers={["Nama", "Username", "Role", "Aktif", "MFA", "Aksi"]}
            rows={users.map((u) => [
              u.name,
              u.username,
              u.role,
              u.isActive ? "Ya" : "Tidak",
              u.twoFactorEnabled ? "Aktif" : "Belum",
              u.id !== user.id ? (
                <Link key="edit" href={`?edit=${u.id}`}>
                  Edit Akses
                </Link>
              ) : (
                "Akun Anda"
              ),
            ])}
          />
          <section className="panel">
            <h2>Ubah Akses</h2>
            {editing ? (
              <ActionForm
                key={editing.id}
                base={{ id: editing.id }}
                action="user-access"
                fields={[
                  {
                    name: "role",
                    label: "Role",
                    value: editing.role,
                    type: "select",
                    options: [
                      "ADMIN",
                      "WAREHOUSE",
                      "TECHNICIAN",
                      "AUDITOR",
                    ].map((r) => ({ id: r, name: r })),
                    required: true,
                  },
                  {
                    name: "active",
                    label: "Aktif",
                    type: "checkbox",
                    value: editing.isActive,
                  },
                  {
                    name: "emergencyIssue",
                    label:
                      "Permission emergency consumable (khusus Admin; hanya setelah disahkan manajemen)",
                    type: "checkbox",
                    value: editing.emergencyIssue,
                  },
                  { name: "reason", label: "Alasan", required: true },
                ]}
              />
            ) : (
              <p>Pilih Edit Akses pada pengguna yang ingin diubah.</p>
            )}
            <h2 style={{ marginTop: 32 }}>Tambah Akun Internal</h2>
            <ActionForm
              action="user-create"
              label="Buat Akun"
              fields={[
                { name: "username", label: "Username baru", required: true },
                { name: "name", label: "Nama lengkap", required: true },
                {
                  name: "role",
                  label: "Role",
                  type: "select",
                  options: ["ADMIN", "WAREHOUSE", "TECHNICIAN", "AUDITOR"].map(
                    (r) => ({ id: r, name: r }),
                  ),
                  value: "TECHNICIAN",
                  required: true,
                },
                {
                  name: "password",
                  label: "Password sementara (minimal 16 karakter)",
                  type: "password",
                  required: true,
                },
                {
                  name: "reason",
                  label: "Dasar pembuatan akun",
                  required: true,
                },
              ]}
            />
            <h2 style={{ marginTop: 32 }}>Reset Password Pengguna</h2>
            <ActionForm
              action="user-reset"
              label="Reset & Cabut Session"
              fields={[
                {
                  name: "id",
                  label: "Akun",
                  type: "select",
                  options: users
                    .filter((u) => u.id !== user.id)
                    .map((u) => ({ id: u.id, name: u.name })),
                  required: true,
                },
                {
                  name: "password",
                  label: "Password sementara baru (minimal 16 karakter)",
                  type: "password",
                  required: true,
                },
                { name: "reason", label: "Alasan reset", required: true },
              ]}
            />
          </section>
        </>
      );
    }
    if (path === "/admin/settings") {
      const settings = await getSettings();
      permit(user, "users");
      return (
        <>
          <Heading
            title="Pengaturan"
            description="Baseline kebijakan perlu disahkan pemilik proses sebelum operasional penuh."
          />
          <section className="panel">
            <ActionForm
              action="settings"
              fields={[
                {
                  name: "timezone",
                  label: "Timezone",
                  type: "select",
                  options: [
                    "Asia/Makassar",
                    "Asia/Singapore",
                    "Asia/Jakarta",
                  ].map((v) => ({ id: v, name: v })),
                  value: String(settings.timezone),
                  required: true,
                },
                {
                  name: "pickupHours",
                  label: "Masa reservasi (jam)",
                  type: "number",
                  value: String(settings.pickupHours),
                  required: true,
                },
                {
                  name: "formCode",
                  label: "Kode formulir QMS (kosong bila belum sah)",
                  value: String(settings.formCode),
                },
                {
                  name: "formRevision",
                  label: "Revisi formulir",
                  value: String(settings.formRevision),
                },
                {
                  name: "reason",
                  label: "Dasar keputusan/perubahan",
                  required: true,
                },
              ]}
            />
          </section>
        </>
      );
    }
    if (path === "/admin/audit") {
      permit(user, "read");
      const rows = await db.audit.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const presented = await presentAudits(rows);
      return (
        <>
          <Heading
            title="Riwayat aktivitas"
            description="Pelaku, tindakan dan perubahan. Nama/peran memakai data pengguna saat ini; rekaman asli tidak dapat diedit atau dihapus."
          />
          <Table
            headers={["Waktu", "Aktor", "Aksi", "Objek", "Detail"]}
            rows={rows.map((r, index) => [
              <DateLabel key="time" value={r.createdAt} />,
              presented[index].actor,
              presented[index].action,
              presented[index].object,
              <details key="payload">
                <summary>Lihat rincian</summary>
                <p>{presented[index].summary}</p>
              </details>,
            ])}
          />
        </>
      );
    }
    if (path === "/admin/overrides") {
      permit(user, "read");
      const rows = await db.record.findMany({
        where: { kind: "emergency_override" },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const related = await db.document.findMany({
        where: {
          id: {
            in: rows
              .map((r) => r.referenceId)
              .filter((id): id is string => !!id),
          },
        },
        include: { lines: true },
      });
      return (
        <>
          <Heading
            title="Tinjau persetujuan darurat"
            description="Persetujuan khusus untuk kebutuhan komponen mendesak. Reservasi belum berarti barang sudah diserahkan."
          />
          <section className="panel">
            <h2>Kapan dan siapa yang menggunakan?</h2>
            <p>
              Untuk kebutuhan consumable mendesak ketika persetujuan normal
              terhambat. Hanya admin dengan izin darurat khusus dapat
              menyetujui, dengan alasan dan dasar kewenangan; tidak untuk
              permintaannya sendiri atau peminjaman alat.
            </p>
            <ol>
              <li>Teknisi mengajukan kebutuhan.</li>
              <li>Admin berizin mencatat persetujuan darurat dan reservasi.</li>
              <li>
                Penerima mengakui; gudang memposting penyerahan. Baru saat itu
                stok fisik berkurang.
              </li>
              <li>
                Gudang atau auditor selain pelaku memeriksa alasan, bukti dan
                tindak lanjut.
              </li>
            </ol>
            <p>
              Review tidak menghapus pengeluaran atau mengembalikan stok.
              Koreksi melalui transaksi berjejak. Definisi mendesak dan tenggat
              pemeriksaan mengikuti SOP perusahaan.
            </p>
          </section>
          {!rows.length && (
            <p className="panel">
              Belum ada persetujuan darurat untuk ditinjau.
            </p>
          )}
          {rows.map((r) => (
            <section className="panel" key={r.id}>
              <p>
                <Link href={`/admin/requests/${r.referenceId}`}>
                  {related.find((d) => d.id === r.referenceId)?.number ||
                    "Lihat transaksi"}
                </Link>{" "}
                -{" "}
                {r.status === "reviewed" ? "Review selesai" : "Menunggu review"}
                <span>
                  {" "}
                  -{" "}
                  {(() => {
                    const d = related.find((d) => d.id === r.referenceId);
                    return !d
                      ? "Transaksi tidak ditemukan"
                      : d.lines.some((l) => l.fulfilled.gt(0))
                        ? "Sudah diserahkan"
                        : ["cancelled", "rejected", "expired"].includes(
                              d.status,
                            )
                          ? "Tidak dilanjutkan"
                          : "Belum diserahkan";
                  })()}
                </span>
              </p>
              <p>{String((r.payload as { reason: string }).reason)}</p>
              {r.status === "pending_review" &&
                ["WAREHOUSE", "AUDITOR"].includes(user.role) &&
                r.actorId !== user.id && (
                  <ActionForm
                    action="review-override"
                    label="Selesaikan Review"
                    base={{ id: r.id }}
                    fields={[
                      {
                        name: "reason",
                        label: "Hasil pemeriksaan dan tindak lanjut",
                        type: "textarea",
                        required: true,
                      },
                    ]}
                  />
                )}
            </section>
          ))}
        </>
      );
    }
    if (path === "/admin/reports") {
      permit(user, "read");
      return (
        <>
          <Heading
            title="Laporan Inventory"
            description="Ringkasan saldo dan ledger; ekspor mengikuti hak akses dan dicatat."
          />
          <div className="actions">
            <form className="form-grid" action="/api/reports" target="_blank">
              <label>
                Jenis laporan
                <select name="type">
                  {[
                    ["stock", "Saldo Quantity"],
                    ["assets", "Unit Aset"],
                    ["loans", "Pinjaman & Overdue"],
                    ["reservations", "Reservasi"],
                    ["waste", "Waste"],
                    ["projects", "Pemakaian Proyek"],
                    ["stocktakes", "Stock Opname"],
                    ["audit", "Audit"],
                  ].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Format
                <select name="format">
                  <option value="xlsx">Excel</option>
                  <option value="csv">CSV</option>
                  <option value="print">Cetak / Simpan PDF</option>
                </select>
              </label>
              <label>
                Lokasi
                <select name="location">
                  <option value="">Semua lokasi</option>
                  {options("location").map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Proyek
                <select name="project">
                  <option value="">Semua proyek</option>
                  {options("project").map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Dari tanggal
                <input type="date" name="from" />
              </label>
              <label>
                Sampai tanggal
                <input type="date" name="to" />
              </label>
              <button type="submit">Buka / Unduh Laporan</button>
            </form>
          </div>
          <Table
            headers={[
              "SKU",
              "Nama",
              "Lokasi",
              "Fisik",
              "Reservasi",
              "Tersedia",
              "Satuan",
            ]}
            rows={items.flatMap((i) =>
              i.balances.map((b) => [
                i.sku,
                i.name,
                lookup(b.locationId),
                b.onHand.toString(),
                b.reserved.toString(),
                b.onHand.sub(b.reserved).toString(),
                lookup(i.unitId),
              ]),
            )}
          />
        </>
      );
    }
    if (path === "/admin/issues/new" || path === "/admin/checkouts/new") {
      redirect("/admin/requests");
    }
    notFound();
  }
}
