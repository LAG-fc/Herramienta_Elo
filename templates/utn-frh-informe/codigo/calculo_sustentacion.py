"""Sustentación por unidad de envergadura de un perfil simétrico
según la teoría de perfil delgado (C_l = 2*pi*alfa).

Condiciones: atmósfera estándar (ISA) a nivel del mar.
"""
import math

RHO = 1.225        # densidad [kg/m^3]
MU = 1.789e-5      # viscosidad dinámica [Pa s]
V = 50.0           # velocidad de la corriente libre [m/s]
C = 0.30           # cuerda [m]

q = 0.5 * RHO * V**2          # presión dinámica [Pa]
reynolds = RHO * V * C / MU   # número de Reynolds [-]

print(f"q  = {q:.2f} Pa")
print(f"Re = {reynolds:.3e}")
print(f"{'alfa [°]':>9} {'C_l [-]':>8} {'L_prima [N/m]':>14}")
for alfa_deg in range(0, 12, 2):
    cl = 2 * math.pi * math.radians(alfa_deg)
    l_prima = q * C * cl
    print(f"{alfa_deg:9d} {cl:8.3f} {l_prima:14.1f}")
