import React, { useCallback, useState } from 'react';
import { Text, TextColor, TextVariant } from '@metamask/design-system-react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { getSelectedInternalAccount } from '../../../selectors';
import { getCurrentChainId } from '../../../../shared/lib/selectors/networks';
import { HEGOTA_CHAIN_ID } from '../../../../shared/lib/onedo-runtime/post-quantum';
import { MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE } from '../../../helpers/constants/routes';
import { postQuantumSummary } from '../../../store/actions';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { SmartAccountHeaderButton } from '../app-header/smart-account-header-button';
import {
  getRuntimeAppUrl,
  getRuntimeAppsForSurface,
} from './runtime-app-registry';
import {
  SessionPayIcon,
  NFTMarketVoxelDart,
  WillMonolith,
  FlashLoanPower,
  DexPixel,
  GiftIcon,
  PayIcon,
  RedPacketIcon,
} from './runtime-tab-icons';

const defaultVisibleAppCount = 4;

const walletRuntimeApps = getRuntimeAppsForSurface('wallet').filter(
  (app) => app.id !== 'settings',
);

const ICON_BY_APP_ID = {
  redpacket: RedPacketIcon,
  gift: GiftIcon,
  pay: PayIcon,
  dex: DexPixel,
  nftmarket: NFTMarketVoxelDart,
  flashloan: FlashLoanPower,
  will: WillMonolith,
  sessionpay: SessionPayIcon,
} as const;

export const RuntimeTools = () => {
  const t = useI18nContext();
  const navigate = useNavigate();
  const payer = useSelector(getSelectedInternalAccount)?.address;
  const onHegota =
    Number(useSelector(getCurrentChainId)) === HEGOTA_CHAIN_ID &&
    Boolean(payer?.startsWith('0x'));
  const [summary, setSummary] = useState<{
    payer: string;
    address: string;
    balance: string;
    ecdsaDisabled: boolean;
  }>();
  React.useEffect(() => {
    setSummary(undefined);
    if (!onHegota || !payer) {
      return undefined;
    }
    let stopped = false;
    let pending = false;
    const refresh = async () => {
      if (pending) {
        return;
      }
      pending = true;
      const result = await postQuantumSummary(payer).catch(() => null);
      if (!stopped) {
        setSummary(
          result?.ecdsaDisabled &&
            result.address.toLowerCase() === payer.toLowerCase()
            ? { payer, ...result }
            : undefined,
        );
      }
      pending = false;
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [onHegota, payer]);
  const selected = onHegota && summary?.payer === payer ? summary : undefined;
  const [showAllApps, setShowAllApps] = useState(false);
  const [runtimeActive, setRuntimeActive] = useState(false);
  const handleRuntimeStatusChange = useCallback(
    ({ isActive, isChecking }: { isActive: boolean; isChecking: boolean }) => {
      setRuntimeActive(isActive && !isChecking);
    },
    [],
  );
  const visibleApps = showAllApps
    ? walletRuntimeApps
    : walletRuntimeApps.slice(0, defaultVisibleAppCount);

  return (
    <section className="runtime-tools" data-testid="runtime-tools">
      <div className="runtime-tools__header">
        <Text variant={TextVariant.BodySm} color={TextColor.TextAlternative}>
          {t('runtime')}
        </Text>
        {runtimeActive || selected ? (
          <button
            type="button"
            className="runtime-tools__toggle"
            data-testid="runtime-tools-toggle"
            aria-expanded={showAllApps}
            onClick={() => setShowAllApps((isExpanded) => !isExpanded)}
          >
            {t(showAllApps ? 'showLess' : 'all')}
          </button>
        ) : null}
      </div>
      {payer && (selected || runtimeActive) && (
        <button
          type="button"
          data-testid="pq-manage"
          className="w-full p-2 text-left text-default rounded-lg bg-alternative"
          onClick={() =>
            navigate(
              `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(
                payer,
              )}`,
            )
          }
        >
          {t('runtimeMode')} · {selected ? t('pqManage') : t('runtimeOnly')}
          {selected && (
            <span className="block break-all">
              {selected.address.slice(0, 8)}…{selected.address.slice(-6)} ·{' '}
              {selected.balance} ETH
              {selected.ecdsaDisabled && (
                <span className="block" data-testid="pq-ecdsa-disabled">
                  {t('pqOldKeyDisabled')}
                </span>
              )}
            </span>
          )}
        </button>
      )}
      {!selected && (
        <SmartAccountHeaderButton
          placement="runtime"
          onStatusChange={handleRuntimeStatusChange}
        />
      )}
      {runtimeActive || selected ? (
        <div className="runtime-tools__grid">
          {visibleApps.map((app) => {
            const Icon = ICON_BY_APP_ID[app.id as keyof typeof ICON_BY_APP_ID];

            return (
              <button
                type="button"
                key={app.id}
                className="runtime-tools__item"
                data-testid={`runtime-tool-${app.id}`}
                onClick={() =>
                  global.platform.openTab({ url: getRuntimeAppUrl(app) })
                }
              >
                {Icon ? (
                  <span className="runtime-tools__icon-frame">
                    <Icon
                      aria-hidden="true"
                      className={`runtime-tools__icon runtime-tools__icon--${app.id}`}
                    />
                  </span>
                ) : null}
                <span className="runtime-tools__label">{app.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
};
