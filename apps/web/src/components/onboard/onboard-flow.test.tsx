import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnboardFlow } from "@/components/onboard/onboard-flow";
import { renderWithIntl } from "@/test/render";

const SAVED = {
  full_name: "สมชาย ใจดี",
  birth_date: "1955-04-02",
  phone: "0812345678",
  national_id_last4: "1234",
  district: "bangrak",
  address: "99 ถนนสีลม",
};

type Call = { method: string; body: unknown };

/** A fake /api/profile. `initial` is what GET returns first: 404, 503 or a saved profile. */
function fakeApi(initial: "none" | "unavailable" | "saved", put = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "PUT") return new Response("{}", { status: put });
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (initial === "saved") {
        return Response.json({ profile: SAVED, consented_at: "2026-11-30T04:00:00.000Z" });
      }
      return new Response("{}", { status: initial === "none" ? 404 : 503 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const heading = (name: string) => screen.findByRole("heading", { name });

/** Each step moves focus to its heading one frame after it renders; wait for that, as a person would, before typing. */
async function onStep(name: string) {
  const h = await heading(name);
  await waitFor(() => expect(h).toHaveFocus());
}

async function fillAndReachReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "เริ่มเลย" }));
  await onStep("ชื่อและวันเกิด");
  await user.type(screen.getByLabelText("ชื่อ-นามสกุล"), "สมชาย ใจดี");
  await user.type(screen.getByLabelText("วัน"), "2");
  await user.selectOptions(screen.getByLabelText("เดือน"), "4");
  await user.type(screen.getByLabelText("ปี"), "2498");
  await user.click(screen.getByRole("button", { name: "ต่อไป" }));

  await onStep("ติดต่อและยืนยันตัว");
  await user.type(screen.getByLabelText("เบอร์โทรศัพท์"), "081-234 5678");
  await user.type(screen.getByLabelText("เลขบัตรประชาชน 4 ตัวท้าย"), "1234");
  await user.click(screen.getByRole("button", { name: "ต่อไป" }));

  await onStep("ที่อยู่สำหรับติดต่อ");
  await user.selectOptions(screen.getByLabelText("เขต"), "bangrak");
  await user.type(screen.getByLabelText("ที่อยู่"), "99 ถนนสีลม");
  await user.click(screen.getByRole("button", { name: "ต่อไป" }));
  await onStep("ตรวจข้อมูลของคุณ");
}

describe("OnboardFlow", () => {
  it("starts at the intro when nothing is saved", async () => {
    fakeApi("none");
    renderWithIntl(<OnboardFlow />);
    expect(await heading("กรอกฟอร์มให้ครั้งเดียว ใช้ได้ทุกเรื่อง")).toBeInTheDocument();
  });

  it("does not move on from an empty step, and names what is missing", async () => {
    fakeApi("none");
    const user = userEvent.setup();
    renderWithIntl(<OnboardFlow />);
    await user.click(await screen.findByRole("button", { name: "เริ่มเลย" }));
    await onStep("ชื่อและวันเกิด");
    await user.click(screen.getByRole("button", { name: "ต่อไป" }));

    expect(screen.getAllByText("กรุณากรอกช่องนี้").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByLabelText("ชื่อ-นามสกุล")).toHaveFocus());
    expect(screen.getByRole("heading", { name: "ชื่อและวันเกิด" })).toBeInTheDocument();
  });

  it("will not save without the permission box, and sends nothing", async () => {
    const calls = fakeApi("none");
    const user = userEvent.setup();
    renderWithIntl(<OnboardFlow />);
    await fillAndReachReview(user);

    await user.click(screen.getByRole("button", { name: "บันทึก" }));
    expect(screen.getByText("ติ๊กช่องอนุญาตก่อนจึงจะบันทึกได้")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });

  it("saves the right body, with consent, and shows the saved screen", async () => {
    const calls = fakeApi("none");
    const user = userEvent.setup();
    renderWithIntl(<OnboardFlow />);
    await fillAndReachReview(user);

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "บันทึก" }));

    expect(await heading("บันทึกแล้ว")).toBeInTheDocument();
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({ ...SAVED, consent: true });
  });

  it("keeps the person on the check screen with a message when the save fails", async () => {
    fakeApi("none", 500);
    const user = userEvent.setup();
    renderWithIntl(<OnboardFlow />);
    await fillAndReachReview(user);

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "บันทึก" }));
    expect(await screen.findByText("บันทึกไม่สำเร็จ ลองอีกครั้ง")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "ตรวจข้อมูลของคุณ" })).toBeInTheDocument();
  });

  it("shows saved details with the year in พ.ศ., and masks the ID", async () => {
    fakeApi("saved");
    renderWithIntl(<OnboardFlow />);
    expect(await heading("ข้อมูลของฉัน")).toBeInTheDocument();
    expect(screen.getByText("2 เมษายน 2498")).toBeInTheDocument();
    expect(screen.getByText("•••• 1234")).toBeInTheDocument();
    expect(screen.getByText("บางรัก")).toBeInTheDocument();
  });

  it("asks once, then deletes", async () => {
    const calls = fakeApi("saved");
    const user = userEvent.setup();
    renderWithIntl(<OnboardFlow />);
    await user.click(await screen.findByRole("button", { name: "ลบข้อมูลทั้งหมดของฉัน" }));
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);

    await user.click(await screen.findByRole("button", { name: "ลบข้อมูล" }));
    expect(await heading("ลบข้อมูลแล้ว")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  });

  it("says saving is unavailable when the server has no storage key, and leads home", async () => {
    fakeApi("unavailable");
    renderWithIntl(<OnboardFlow />);
    expect(await heading("ตอนนี้ยังบันทึกข้อมูลไม่ได้")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "กลับหน้าแรก" })).toBeInTheDocument();
  });

  it("offers a retry when the first load fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    renderWithIntl(<OnboardFlow />);
    await waitFor(() => expect(screen.getByRole("button", { name: "ลองอีกครั้ง" })).toBeInTheDocument());
  });
});
