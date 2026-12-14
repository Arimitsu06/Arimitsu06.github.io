"""
HCN <-> HNC potential energy surface for the home page background.

A relaxed 2D scan in Jacobi coordinates at PBE0/def2-TZVP (the reaction is the
HCN/HNC isomerization in GMTKN55's BH76 subset):

  R      distance from the CN centre of mass to H (angstrom)
  theta  angle of H around the CN axis: 0 deg = H on the carbon side (HCN),
         180 deg = H on the nitrogen side (HNC)
  r(CN)  relaxed at every (R, theta) by a parabola through three bond lengths

Then: bicubic interpolation of the grid, a string-method minimum energy path
between the two minima, and the stationary points (HCN, HNC, TS) on that path.
Energies are in kcal/mol relative to HCN.

Run it as independent processes (a multiprocessing pool deadlocks with pyscf
on macOS), each scanning every Nth angle, then combine:

  for i in 0 1 2 3 4 5 6 7; do python _tools/hcn_pes.py --part $i/8 & done; wait
  python _tools/hcn_pes.py --combine      (writes assets/data/hcn_pes.json)

Needs pyscf, numpy and scipy (conda-forge has prebuilt pyscf).
"""
import glob
import json
import os
import sys

import numpy as np

os.environ.setdefault("OMP_NUM_THREADS", "1")

HARTREE_TO_KCAL = 627.5094740631
MASS_C, MASS_N = 12.000, 14.003074
BASIS, XC = "def2-tzvp", "pbe0"
THETAS = np.arange(0, 181, 6.0)           # degrees
RS = np.round(np.arange(0.9, 2.701, 0.06), 3)   # angstrom
R_CN = (1.13, 1.17, 1.21)                 # bond lengths for the parabola


def geometry(R, theta_deg, r_cn):
    """Cartesian geometry (angstrom) with the CN centre of mass at the origin."""
    m = MASS_C + MASS_N
    zc, zn = -r_cn * MASS_N / m, r_cn * MASS_C / m
    th = np.radians(theta_deg)
    hx, hz = R * np.sin(th), -R * np.cos(th)
    return f"H {hx:.6f} 0 {hz:.6f}; C 0 0 {zc:.6f}; N 0 0 {zn:.6f}"


def energy(R, theta, r_cn, dm0=None):
    from pyscf import dft, gto
    mol = gto.M(atom=geometry(R, theta, r_cn), basis=BASIS, verbose=0)
    mf = dft.RKS(mol)
    mf.xc = XC
    mf.conv_tol = 1e-7
    mf.max_cycle = 200
    e = mf.kernel(dm0=dm0)
    if not mf.converged:
        mf = mf.newton()
        e = mf.kernel(dm0=mf.make_rdm1())
    return (e if mf.converged else np.nan), mf.make_rdm1()


def relaxed(R, theta, dm0=None):
    """Energy with r(CN) relaxed: fit a parabola through three bond lengths."""
    es, dm = [], dm0
    for r in R_CN:
        e, dm = energy(R, theta, r, dm)
        es.append(e)
    es = np.array(es)
    if np.any(np.isnan(es)):
        return np.nan, dm
    a, b, c = np.polyfit(R_CN, es, 2)
    if a <= 0:
        return es.min(), dm
    r_star = np.clip(-b / (2 * a), R_CN[0] - 0.03, R_CN[-1] + 0.03)
    return a * r_star ** 2 + b * r_star + c, dm


def scan_theta(theta):
    """One column of the grid; walks out in R reusing the density as a guess."""
    out, dm = [], None
    for R in RS[::-1]:          # start far out, where SCF is easiest
        e, dm = relaxed(R, theta, dm)
        out.append(None if np.isnan(e) else float(e))
    print(f"  theta {theta:5.1f} done", flush=True)
    return out[::-1]


HERE = os.path.dirname(os.path.abspath(__file__))
PARTS = os.path.join(HERE, "hcn_pes_parts")


def run_part(i, n):
    os.makedirs(PARTS, exist_ok=True)
    for k in range(i, len(THETAS), n):
        col = scan_theta(THETAS[k])
        with open(os.path.join(PARTS, f"theta_{k:03d}.json"), "w") as fh:
            json.dump(col, fh)


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--part":
        i, n = map(int, sys.argv[2].split("/"))
        return run_part(i, n)
    cols = []
    for k in range(len(THETAS)):
        with open(os.path.join(PARTS, f"theta_{k:03d}.json")) as fh:
            cols.append([np.nan if v is None else v for v in json.load(fh)])
    E = np.array(cols, dtype=float).T          # rows: R, cols: theta (hartree)

    from scipy.interpolate import RectBivariateSpline
    from scipy.optimize import minimize, minimize_scalar

    ok = ~np.isnan(E)
    if not ok.all():                          # patch rare failures from neighbours
        E[~ok] = np.nanmax(E)
    # cap the wall where H sits on top of C or N (~150 kcal/mol up) so the
    # interpolation doesn't ring next to it
    E = np.minimum(E, np.nanmin(E) + 0.24)
    spline = RectBivariateSpline(RS, THETAS, E, kx=3, ky=3)
    f = lambda R, t: float(spline(R, t)[0, 0])

    # minima along the linear geometries
    hcn = minimize_scalar(lambda R: f(R, 0.0), bounds=(1.3, 2.1), method="bounded")
    hnc = minimize_scalar(lambda R: f(R, 180.0), bounds=(1.2, 2.0), method="bounded")
    p0, p1 = np.array([hcn.x, 0.0]), np.array([hnc.x, 180.0])

    # string method: relax a chain of images, keep them evenly spaced
    scale = np.array([1.0, 1 / 60.0])        # make 1 angstrom ~ 60 degrees
    n_img = 41
    path = np.linspace(p0, p1, n_img)
    path[:, 0] -= 0.35 * np.sin(np.linspace(0, np.pi, n_img))   # bow inward
    for it in range(3000):
        g = np.array([[spline(R, t, dx=1)[0, 0], spline(R, t, dy=1)[0, 0]] for R, t in path])
        d = -(g / scale ** 2)[1:-1]                      # steepest descent in scaled space
        step = np.linalg.norm(d * scale, axis=1, keepdims=True)
        path[1:-1] += d / np.maximum(step, 1e-12) * np.minimum(step, 1) * (0.006 * 0.999 ** it)
        path[:, 0] = np.clip(path[:, 0], RS[0], RS[-1]); path[:, 1] = np.clip(path[:, 1], 0, 180)
        seg = np.cumsum(np.r_[0, np.linalg.norm(np.diff(path * scale, axis=0), axis=1)])
        u = np.linspace(0, seg[-1], n_img)
        path = np.c_[np.interp(u, seg, path[:, 0]), np.interp(u, seg, path[:, 1])]
    e_path = np.array([f(R, t) for R, t in path])
    i_ts = int(np.argmax(e_path))
    ts = minimize(lambda x: np.sum(np.array([spline(x[0], x[1], dx=1)[0, 0],
                                             spline(x[0], x[1], dy=1)[0, 0] / 60]) ** 2),
                  path[i_ts], method="Nelder-Mead", options={"xatol": 1e-5, "fatol": 1e-14})
    ts_R, ts_t = ts.x

    # precise single points (r(CN) relaxed) at the three stationary points
    e_ref = relaxed(hcn.x, 0.0)[0]
    points = []
    for name, R, t in (("HCN", hcn.x, 0.0), ("TS", ts_R, ts_t), ("HNC", hnc.x, 180.0)):
        e = relaxed(R, t)[0]
        points.append({"name": name, "R": round(float(R), 4), "theta": round(float(t), 2),
                       "E": round(float((e - e_ref) * HARTREE_TO_KCAL), 2)})
        print(f"  {name:3s}  R={R:.3f} A  theta={t:6.2f} deg  E={points[-1]['E']:7.2f} kcal/mol")

    data = {
        "reaction": "HCN ⇌ HNC isomerization",
        "method": "PBE0/def2-TZVP",
        "source": "GMTKN55 (BH76 subset)",
        "coords": "Jacobi: R = CN centre of mass to H (angstrom), theta = angle from the C end (deg); r(CN) relaxed",
        "R": RS.tolist(),
        "theta": THETAS.tolist(),
        "E": np.round((E - e_ref) * HARTREE_TO_KCAL, 3).tolist(),
        "path": [[round(float(R), 4), round(float(t), 3)] for R, t in path],
        "points": points,
    }
    out = os.path.join(HERE, "..", "assets", "data", "hcn_pes.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as fh:
        json.dump(data, fh, separators=(",", ":"))
    print("wrote", os.path.normpath(out))


if __name__ == "__main__":
    sys.exit(main())
