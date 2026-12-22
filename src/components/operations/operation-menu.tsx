"use client";

import { useActionState, useEffect, useState } from "react";
import { Copy, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { deleteOperationAction, duplicateOperationAction, setOperationStatusAction } from "@/modules/operations/actions";
import { ActionMenu, MenuConfirm, MenuItem, MenuLink, useCloseMenu } from "@/components/ui/menu";
import { FormMessage } from "@/components/ui/form-controls";

interface Props {
  operationId: string;
  name: string;
  status: "ACTIVE" | "PAUSED";
  kind: "JOBS" | "EVENTS";
}

function Options({ operationId, name, status, kind }: Props) {
  const close = useCloseMenu();
  const [deleting, setDeleting] = useState(false);
  const [removeState, remove] = useActionState(deleteOperationAction, undefined);
  const [statusState, toggle] = useActionState(setOperationStatusAction, undefined);
  const [copyState, copy] = useActionState(duplicateOperationAction, undefined);
  // Pausou ou retomou: a página atualiza sozinha, o menu fecha.
  useEffect(() => {
    if (statusState?.ok) close();
  }, [statusState]); // eslint-disable-line react-hooks/exhaustive-deps
  if (deleting)
    return (
      <MenuConfirm
        action={remove}
        title={`Excluir “${name}”?`}
        detail={`O histórico de execuções some junto. ${kind === "EVENTS" ? "Os eventos já encontrados continuam em Eventos." : "As vagas já encontradas continuam em Oportunidades."}`}
        error={removeState && !removeState.ok ? removeState.message : undefined}
        onCancel={close}
      >
        <input type="hidden" name="_operationId" value={operationId} />
      </MenuConfirm>
    );
  const message = [statusState, copyState].find((s) => s && !s.ok);
  return (
    <>
      <MenuLink icon={<Pencil aria-hidden />} href={`/operacoes/${operationId}/editar`}>
        Editar
      </MenuLink>
      <form action={toggle}>
        <input type="hidden" name="_operationId" value={operationId} />
        <input type="hidden" name="status" value={status === "ACTIVE" ? "PAUSED" : "ACTIVE"} />
        <MenuItem type="submit" icon={status === "ACTIVE" ? <Pause aria-hidden /> : <Play aria-hidden />}>
          {status === "ACTIVE" ? "Pausar" : "Retomar"}
        </MenuItem>
      </form>
      <form action={copy}>
        <input type="hidden" name="_operationId" value={operationId} />
        <MenuItem type="submit" icon={<Copy aria-hidden />}>
          Duplicar
        </MenuItem>
      </form>
      <MenuItem icon={<Trash2 aria-hidden />} tone="danger" onClick={() => setDeleting(true)}>
        Excluir
      </MenuItem>
      {message ? <FormMessage state={message} className="m-2" /> : null}
    </>
  );
}

export function OperationMenu(props: Props & { className?: string }) {
  return (
    <ActionMenu label={`Mais opções de ${props.name}`} title={props.name} className={props.className}>
      <Options {...props} />
    </ActionMenu>
  );
}
