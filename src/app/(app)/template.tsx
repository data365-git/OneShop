// Har navigatsiyada qayta o'rnatiladi - yangi sahifa yengil paydo bo'ladi.
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-fadeIn">{children}</div>;
}
