import { requireUser } from '@/lib/auth';
import { clientCode } from '@/lib/config';
import { getSettings, renderWarehouse } from '@/lib/settings';
import Copy from '@/components/Copy';
import { Title } from '@/components/ui';

export default async function WarehouseAddressPage() {
  const u = await requireUser();
  const code = clientCode(u.client_no);
  const s = await getSettings();
  const { address, hint } = renderWarehouse(s, code);

  return (
    <div className="stack">
      <Title>Адрес склада в Китае</Title>
      <div className="card">
        <div className="small muted">Ваш личный номер</div>
        <div className="row between">
          <span className="code big">{code}</span>
          <Copy text={code} />
        </div>
      </div>
      <div className="card stack">
        <div className="pre">{address}</div>
        <Copy text={address} label="Скопировать адрес" />
      </div>
      <div className="card small muted pre">
        {hint || `Личный номер ${code} обязателен: укажите его в имени получателя и в адресе. Без него мы не сможем определить, чья это посылка.`}
      </div>
    </div>
  );
}