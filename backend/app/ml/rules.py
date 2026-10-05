"""
Hypertension rules
"""

def calculate_hypertension(sys_bp: float, dia_bp: float) -> int:
    """
    Calculate hypertension based on sysBP and diaBP.
    Rule: sysBP >= 140 OR diaBP >= 90
    Returns 1 if true, 0 otherwise.
    Validates that the input values are numeric.
    """
    try:
        sys_bp = float(sys_bp)
        dia_bp = float(dia_bp)
    except (ValueError, TypeError):
        raise ValueError("sysBP and diaBP must be numeric values.")
        
    if sys_bp <= 0 or dia_bp <= 0:
        raise ValueError("sysBP and diaBP must be positive values.")
        
    if sys_bp >= 140 or dia_bp >= 90:
        return 1
    return 0
