"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import type { SendContact, SendContactRow } from "@/lib/send/contacts";
import { formatSeconds, useDate } from "./ui";

/** La ruta del contacto: el email codificado en un segmento. */
export const contactHref = (email: string) =>
  `/app/send/contacts/${encodeURIComponent(email)}`;

/** Contactos (/app/send/contacts): cada email que abrió algo, en todos los documentos y espacios. */
export function SendContactsList({
  items,
  q,
}: {
  items: SendContactRow[];
  q: string;
}) {
  const t = useTranslations("send");
  const router = useRouter();
  const date = useDate();
  const [query, setQuery] = useState(q);
  const search = (e: FormEvent) => {
    e.preventDefault();
    router.push(
      `/app/send/contacts${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`,
    );
  };
  return (
    <div className="app-page ui-page sd-page" data-testid="send-contacts">
      <PageHeader
        title={t("contacts.title")}
        description={t("contacts.desc")}
      />
      {(items.length > 0 || q) && (
        <form onSubmit={search} role="search" className="sd-search">
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("contacts.search")}
            aria-label={t("contacts.search")}
            data-testid="send-contacts-search"
          />
        </form>
      )}
      {items.length === 0 ? (
        q ? (
          <EmptyState compact body={t("contacts.noMatch")} />
        ) : (
          <EmptyState
            product="send"
            title={t("contacts.emptyTitle")}
            body={t("contacts.emptyBody")}
            action={{ label: t("nav.documents"), href: "/app/send" }}
          />
        )
      ) : (
        <div className="table-wrap">
          <table className="table sd-table">
            <thead>
              <tr>
                <th scope="col">{t("contacts.colContact")}</th>
                <th scope="col" className="num">
                  {t("contacts.colDocuments")}
                </th>
                <th scope="col" className="num">
                  {t("visits.kVisits")}
                </th>
                <th scope="col" className="num sd-hide-sm">
                  {t("visits.colTime")}
                </th>
                <th scope="col" className="sd-hide-sm">
                  {t("visits.colLast")}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr
                  key={c.email}
                  data-testid="send-contact-row"
                  data-email={c.email}
                >
                  <th scope="row">
                    <Link
                      href={contactHref(c.email)}
                      className="sd-rowlink"
                      data-testid="send-contact-link"
                    >
                      <span className="sd-rowtitle">{c.email}</span>
                      <span className="sd-rowmeta">
                        {c.lastDocumentTitle
                          ? t("contacts.lastOpened", {
                              title: c.lastDocumentTitle,
                            })
                          : ""}
                      </span>
                    </Link>
                    {c.verified && (
                      <span className="sd-tags">
                        <span className="badge badge-ok">
                          {t("visits.verified")}
                        </span>
                      </span>
                    )}
                  </th>
                  <td className="num" data-testid="send-contact-docs">
                    {c.documents}
                  </td>
                  <td className="num" data-testid="send-contact-visits">
                    {c.visits}
                  </td>
                  <td className="num sd-hide-sm">{formatSeconds(c.seconds)}</td>
                  <td className="sd-hide-sm">{date(c.lastVisitAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Un contacto: totales, cada documento que abrió y sus últimas visitas. */
export function SendContactPage({ contact: c }: { contact: SendContact }) {
  const t = useTranslations("send");
  const date = useDate();
  const device = (d: string) =>
    ["desktop", "mobile", "tablet"].includes(d)
      ? t(`visits.device_${d}` as never)
      : d;
  return (
    <div className="app-page ui-page sd-page" data-testid="send-contact">
      <PageHeader
        title={<span className="sd-wrap">{c.email}</span>}
        description={
          <span className="sd-contact-sub">
            {t("contacts.since", { date: date(c.firstVisitAt, false) })}
            {c.verified ? (
              <span className="badge badge-ok">{t("visits.verified")}</span>
            ) : (
              <span className="badge badge-outline">
                {t("visits.unverified")}
              </span>
            )}
          </span>
        }
        back={{ href: "/app/send/contacts", label: t("contacts.title") }}
        actions={
          c.crmContactId ? (
            <Link
              className="btn btn-secondary"
              href={`/app/crm/contacts/${c.crmContactId}`}
              data-testid="send-contact-crm"
            >
              {t("contacts.openCrm")}
            </Link>
          ) : undefined
        }
      />
      <div className="sd-kpis">
        <div>
          <strong className="num" data-testid="send-contact-kpi-visits">
            {c.visits}
          </strong>
          <span>{t("visits.kVisits")}</span>
        </div>
        <div>
          <strong className="num" data-testid="send-contact-kpi-docs">
            {c.documents.length}
          </strong>
          <span>{t("contacts.colDocuments")}</span>
        </div>
        <div>
          <strong className="num">{formatSeconds(c.seconds)}</strong>
          <span>{t("contacts.totalTime")}</span>
        </div>
        <div>
          <strong className="num">{c.downloads}</strong>
          <span>{t("visits.kDownloads")}</span>
        </div>
      </div>

      <section className="sd-contact-section">
        <h2 className="sd-h3">{t("contacts.documentsTitle")}</h2>
        <div className="table-wrap">
          <table
            className="table sd-table"
            data-testid="send-contact-docs-table"
          >
            <thead>
              <tr>
                <th scope="col">{t("home.colTitle")}</th>
                <th scope="col" className="num">
                  {t("visits.kVisits")}
                </th>
                <th scope="col" className="num">
                  {t("visits.colTime")}
                </th>
                <th scope="col" className="num sd-hide-sm">
                  {t("visits.colCompletion")}
                </th>
                <th scope="col" className="sd-hide-sm">
                  {t("visits.colLast")}
                </th>
              </tr>
            </thead>
            <tbody>
              {c.documents.map((d) => (
                <tr key={d.id} data-testid="send-contact-doc">
                  <th scope="row">
                    <Link
                      href={`/app/send/documents/${d.id}?tab=activity`}
                      className="sd-rowlink"
                    >
                      <span className="sd-rowtitle">{d.title}</span>
                    </Link>
                  </th>
                  <td className="num">{d.visits}</td>
                  <td className="num">{formatSeconds(d.seconds)}</td>
                  <td className="num sd-hide-sm">{d.bestCompletion}%</td>
                  <td className="sd-hide-sm">{date(d.lastVisitAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sd-contact-section">
        <h2 className="sd-h3">{t("contacts.visitsTitle")}</h2>
        <div className="table-wrap">
          <table
            className="table sd-table"
            data-testid="send-contact-visits-table"
          >
            <thead>
              <tr>
                <th scope="col">{t("visits.colWhen")}</th>
                <th scope="col">{t("home.colTitle")}</th>
                <th scope="col" className="num">
                  {t("visits.colTime")}
                </th>
                <th scope="col" className="sd-hide-sm">
                  {t("contacts.colWhere")}
                </th>
              </tr>
            </thead>
            <tbody>
              {c.recent.map((v) => (
                <tr key={v.id} data-testid="send-contact-visit">
                  <td>{date(v.startedAt)}</td>
                  <th scope="row">
                    <span className="sd-rowtitle">{v.documentTitle}</span>
                    <span className="sd-rowmeta">
                      {v.linkName}
                      {v.linkName ? " · " : ""}
                      {t("contacts.completion", { pct: v.completion })}
                    </span>
                    {v.forwarded && (
                      <span className="sd-tags">
                        <span className="badge badge-warn">
                          {t("visits.forwarded")}
                        </span>
                      </span>
                    )}
                  </th>
                  <td className="num">{formatSeconds(v.seconds)}</td>
                  <td className="sd-hide-sm">
                    {[device(v.device), v.place].filter(Boolean).join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
