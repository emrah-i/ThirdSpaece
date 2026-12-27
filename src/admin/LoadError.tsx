import { Icon } from '../components/Icon';

/** Shown when something couldn't load: the reason, with Retry to its right. */
export const LoadError = (props: { message: string; retry: () => void }) => (
  <div class="admin-load-error">
    <p role="alert">{props.message}</p>
    <button type="button" class="admin-secondary" onClick={() => props.retry()}><Icon name="retry" />Retry</button>
  </div>
);
