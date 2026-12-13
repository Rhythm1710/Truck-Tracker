import { create } from 'zustand';

export type TabName = 'Map' | 'Trips' | 'Trucks' | 'Fences' | 'Alerts';

interface UiState {
  tab: TabName;
  setTab: (tab: TabName) => void;
  selectedTruckId: string | null;
  selectTruck: (id: string | null) => void;
  tripsTruckId: string | null;
  setTripsTruck: (id: string | null) => void;
  /** Switch tab and, when a truck is named, select it. */
  openTab: (tab: TabName, truckId?: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  tab: 'Map',
  setTab: (tab) => set({ tab }),
  selectedTruckId: null,
  selectTruck: (selectedTruckId) => set({ selectedTruckId }),
  tripsTruckId: null,
  setTripsTruck: (tripsTruckId) => set({ tripsTruckId }),
  openTab: (tab, truckId) => set((state) => ({
    tab,
    selectedTruckId: truckId ?? state.selectedTruckId,
    tripsTruckId: tab === 'Trips' && truckId ? truckId : state.tripsTruckId,
  })),
}));
