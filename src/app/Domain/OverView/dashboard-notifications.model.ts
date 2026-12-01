export interface TicketAddedNotification {
  ticketId: string | number;
  entryRequestId?: string | null;
  isAutomatic?: boolean;
  gateId: string;
  gateNumber: number;
  enterDate: string;  
  hour: number;      
}

export interface TicketExitedNotification {
  ticketId: number;
  gateId: string;
  gateNumber: number;
  exitDate: string;  
  hour: number;      
  price: number;     
}

export interface TicketCollectedNotification {
  ticketId: number;
  collectedAmount: number;
  collectorName: string;
}