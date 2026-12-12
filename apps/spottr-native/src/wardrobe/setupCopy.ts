export function setupCopy(ro: boolean) {
  return {
    zones: ro ? "Zone și capacitate" : "Zones and capacity",
    zone: ro ? "Zona" : "Zone",
    capacityHint: ro
      ? "Un loc poate include mai multe obiecte din aceeași depunere."
      : "One place can hold several items from the same deposit.",
    total: ro ? "Capacitate totală" : "Total capacity",
    remove: ro ? "Elimină" : "Remove",
    inactive: ro ? "Depunerile sunt oprite" : "Deposits are paused",
    coworker: ro ? "Coleg" : "Coworker",
    edit: ro ? "Modifică" : "Edit",
    optional: ro ? "Echipa este opțională" : "Your team is optional",
    owner: ro ? "Tu" : "You",
    fullAccess: ro ? "Acces complet" : "Full access",
    role: ro ? "Rol" : "Role",
    operator: ro ? "Primire și restituire" : "Receive and return items",
    supervisor: ro ? "Poate gestiona și recuperările asistate" : "Can also handle assisted recovery",
    noStaff: ro ? "Continuă fără colegi" : "Continue without staff",
    cancel: ro ? "Renunță" : "Cancel",
  };
}
